/**
 * 图像搜索状态单例（文搜图 / 图片链接 / 上传图片）。
 *
 * 职责：
 * - 维护 results / loading / error / elapsedMs / searched / awaitingKey / source / query；
 * - 发起前校验文本、图片链接与上传数据，非法输入只写本地错误，不请求、不弹错误弹窗；
 * - 缺少 API Key 时打开 Key 弹窗并等待，保存后自动继续本次请求；
 * - 新请求取消旧请求，并用请求序号丢弃过期响应；
 * - 成功响应调用 usage.recordSearch：空结果也记一次成功搜索，由 usage store 判定不计费；
 * - cancel() 只中止在途请求，保留已有结果；reset() 清空全部状态供离开图像页时调用。
 *
 * 本单例不监听路由；路由 watcher 由 App 编排，上传场景由图像页直接调用。
 */

import { computed, ref, shallowRef } from 'vue'

import { searchImages } from '@/lib/api'
import type { ImageSearchRequest } from '@/lib/api'
import { ApiError, isAbortError, normalizeUnknownError } from '@/lib/errors'
import {
  IMAGE_FILE_MAX_BYTES,
  stripBase64DataUrl,
  validateImageQuery,
  validateImageUrl,
 } from '@/lib/imageSearch'
import { useSettings } from '@/stores/settings'
import { useUi } from '@/stores/ui'
import { useUsage } from '@/stores/usage'
import type { ImageSearchResult } from '@/types'

const { settings } = useSettings()
const { requireApiKey, showError } = useUi()
const usage = useUsage()

/** 当前结果的来源：文本查询 / 图片链接 / 上传图片 */
interface ImageSearchSource {
  kind: 'text' | 'url' | 'file'
  /** 当前请求采用的文本 query；图搜图未填写辅助文本时为空串 */
  query: string
  /** 图搜图的查询图预览：图片链接或上传图片的 data URL */
  previewUrl?: string
  fileName?: string
}

/** runText / runByUrl / runByImage 的可选项 */
interface ImageSearchRunOptions {
  /** 同一来源已搜索过时仍重新请求（结果页再次提交、重试） */
  force?: boolean
}

/** 上传图片后交给状态层的内存数据（不写入 localStorage，也不写入 URL） */
interface ImageSearchImageInput {
  base64: string
  dataUrl: string
  fileName?: string
}

type ImageSearchAttempt =
  | { kind: 'text'; query: string }
  | { kind: 'url'; url: string; query: string }
  | { kind: 'file'; image: ImageSearchImageInput; query: string }

/** 当前结果；每次新请求开始时清空旧结果 */
const results = shallowRef<ImageSearchResult[]>([])
const loading = ref(false)
const error = shallowRef<ApiError | null>(null)
/** 最近一次请求耗时（毫秒） */
const elapsedMs = ref(0)
/** 是否已经完成过一次搜索（成功或失败）；用于区分「尚未搜索」与「空结果」 */
const searched = ref(false)
/** 缺少 API Key、等待用户配置；此期间 loading 为 false */
const awaitingKey = ref(false)
/** 最近一次发起请求的来源 */
const source = shallowRef<ImageSearchSource | null>(null)
/** 当前请求采用的文本查询 */
const query = ref('')

/** 当前请求的 AbortController；新请求会取消旧请求 */
let controller: AbortController | null = null
/** 请求序号：只有最新序号的响应 / 错误可以写状态 */
let requestSeq = 0
/** 正在执行的请求 Promise（同一来源并发调用时复用） */
let activeRun: Promise<void> | null = null
/** 最近一次尝试（含上传图片的 base64 / dataUrl，供重试使用） */
let lastAttempt: ImageSearchAttempt | null = null

/**
 * 是否存在可展示的会话状态（顶栏紧凑搜索框与图像首页 hero 的切换依据）。
 *
 * 不包含 `source`：cancel() 会保留来源供重试，但首次搜索在途被取消后既没有结果，
 * 也没有完成或失败标记，页面应回到图像首页，而不是进入结果区的空态骨架。
 */
const hasSession = computed<boolean>(
  () =>
    loading.value ||
    searched.value ||
    awaitingKey.value ||
    error.value !== null ||
    results.value.length > 0,
)

function createLocalError(code: string, message: string): ApiError {
  return new ApiError({ status: null, code, message, context: 'image' })
}

function sourceOf(attempt: ImageSearchAttempt): ImageSearchSource {
  if (attempt.kind === 'text') return { kind: 'text', query: attempt.query }
  if (attempt.kind === 'url') {
    return { kind: 'url', query: attempt.query, previewUrl: attempt.url }
  }
  const fileSource: ImageSearchSource = {
    kind: 'file',
    query: attempt.query,
    previewUrl: attempt.image.dataUrl,
  }
  if (attempt.image.fileName) fileSource.fileName = attempt.image.fileName
  return fileSource
}

function sameAttempt(a: ImageSearchAttempt, b: ImageSearchAttempt): boolean {
  if (a.kind !== b.kind || a.query !== b.query) return false
  if (a.kind === 'url' && b.kind === 'url') return a.url === b.url
  if (a.kind === 'file' && b.kind === 'file') {
    return (
      a.image.base64 === b.image.base64 &&
      a.image.dataUrl === b.image.dataUrl &&
      (a.image.fileName ?? '') === (b.image.fileName ?? '')
    )
  }
  return true
}

/** 让在途请求失效（不弹错误），并清除等待 Key 状态 */
function invalidateActive(): void {
  requestSeq += 1
  controller?.abort()
  controller = null
  activeRun = null
  loading.value = false
  awaitingKey.value = false
}

/** 估算纯 Base64 解码后的字节数（用于上传数据的大小兜底） */
function base64ByteLength(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding)
}

function buildRequest(attempt: ImageSearchAttempt, signal: AbortSignal): ImageSearchRequest {
  const count = settings.resultCount
  if (attempt.kind === 'text') {
    return { type: 'text_to_image', query: attempt.query, count, signal }
  }
  const base = {
    type: 'image_to_image' as const,
    count,
    signal,
    ...(attempt.query ? { query: attempt.query } : {}),
  }
  if (attempt.kind === 'url') return { ...base, image: { url: attempt.url } }
  return { ...base, image: { base64: attempt.image.base64 } }
}

/** 实际发起一次请求（调用前已确认有 API Key 且校验通过） */
async function execute(attempt: ImageSearchAttempt, seq: number): Promise<void> {
  const localController = new AbortController()
  controller = localController

  const startedAt = Date.now()
  loading.value = true
  error.value = null
  elapsedMs.value = 0
  results.value = []
  searched.value = false
  awaitingKey.value = false

  try {
    const data = await searchImages(settings.apiKey, buildRequest(attempt, localController.signal))

    // 过期响应直接丢弃
    if (seq !== requestSeq) return

    results.value = data
    elapsedMs.value = Date.now() - startedAt
    loading.value = false
    searched.value = true

    // 成功响应都计数一次；空结果由 usage store 按 resultCount 判定不计费
    try {
      usage.recordSearch(data.length)
    } catch {
      // 统计失败不影响结果展示
    }
  } catch (caught) {
    if (seq !== requestSeq) return
    if (isAbortError(caught)) {
      loading.value = false
      return
    }
    const normalized =
      caught instanceof ApiError ? caught : normalizeUnknownError(caught, 'image')
    error.value = normalized
    elapsedMs.value = Date.now() - startedAt
    loading.value = false
    searched.value = true
    showError(normalized, 'image')
  } finally {
    if (controller === localController) controller = null
  }
}

/**
 * 发起一次尝试。
 *
 * 非强制且来源与最近一次相同时：loading 中复用进行中的 Promise，已搜索过则直接返回；
 * 本地校验失败只写 error，不请求、不弹全局错误弹窗。
 */
function runAttempt(
  attempt: ImageSearchAttempt,
  options?: ImageSearchRunOptions,
  localError?: ApiError,
): Promise<void> {
  const force = options?.force === true

  if (!localError && !force && lastAttempt && sameAttempt(attempt, lastAttempt)) {
    if (loading.value) return activeRun ?? Promise.resolve()
    if (searched.value) return Promise.resolve()
  }

  lastAttempt = attempt
  source.value = sourceOf(attempt)
  query.value = attempt.query

  if (localError) {
    invalidateActive()
    results.value = []
    error.value = localError
    elapsedMs.value = 0
    searched.value = true
    return Promise.resolve()
  }

  invalidateActive()
  results.value = []
  error.value = null
  elapsedMs.value = 0
  searched.value = false
  const seq = requestSeq

  return new Promise<void>((resolve) => {
    const accepted = requireApiKey(() => {
      // 等待 Key 期间被取消、重置或新请求取代：本次尝试作废
      if (seq !== requestSeq) {
        resolve()
        return
      }
      awaitingKey.value = false
      let run!: Promise<void>
      run = execute(attempt, seq).finally(() => {
        if (activeRun === run) activeRun = null
        resolve()
      })
      activeRun = run
    })

    if (!accepted) {
      awaitingKey.value = true
      loading.value = false
      resolve()
    }
  })
}

/** 以文搜图；空或超长查询只写本地 invalid_query 错误 */
function runText(input: string, options?: ImageSearchRunOptions): Promise<void> {
  const value = (input ?? '').trim()
  const attempt: ImageSearchAttempt = { kind: 'text', query: value }
  const validation = validateImageQuery(value)
  if (!validation.valid) {
    return runAttempt(attempt, options, createLocalError('invalid_query', validation.message))
  }
  return runAttempt(attempt, options)
}

/** 以图片链接搜图；可选辅助文本 */
function runByUrl(
  rawUrl: string,
  inputQuery = '',
  options?: ImageSearchRunOptions,
): Promise<void> {
  const url = (rawUrl ?? '').trim()
  const text = (inputQuery ?? '').trim()
  const attempt: ImageSearchAttempt = { kind: 'url', url, query: text }
  const urlValidation = validateImageUrl(url)
  if (!urlValidation.valid) {
    return runAttempt(attempt, options, createLocalError('invalid_url', urlValidation.message))
  }
  const queryValidation = validateImageQuery(text, false)
  if (!queryValidation.valid) {
    return runAttempt(attempt, options, createLocalError('invalid_query', queryValidation.message))
  }
  return runAttempt(attempt, options)
}

/** 以上传图片（内存中的 base64 / dataUrl）搜图；可选辅助文本，重试不重读文件 */
function runByImage(
  image: ImageSearchImageInput,
  inputQuery = '',
  options?: ImageSearchRunOptions,
): Promise<void> {
  const text = (inputQuery ?? '').trim()
  const base64 = stripBase64DataUrl(typeof image?.base64 === 'string' ? image.base64 : '')
  const dataUrl = typeof image?.dataUrl === 'string' ? image.dataUrl.trim() : ''
  const normalizedImage: ImageSearchImageInput = {
    base64,
    dataUrl,
    ...(typeof image?.fileName === 'string' && image.fileName
      ? { fileName: image.fileName }
      : {}),
  }
  const attempt: ImageSearchAttempt = { kind: 'file', image: normalizedImage, query: text }

  if (!base64) {
    return runAttempt(
      attempt,
      options,
      createLocalError('invalid_image', '图片数据为空，请重新选择图片'),
    )
  }
  if (base64ByteLength(base64) > IMAGE_FILE_MAX_BYTES) {
    return runAttempt(
      attempt,
      options,
      createLocalError('invalid_image', '图片文件不能超过 32 MB'),
    )
  }
  const queryValidation = validateImageQuery(text, false)
  if (!queryValidation.valid) {
    return runAttempt(attempt, options, createLocalError('invalid_query', queryValidation.message))
  }
  return runAttempt(attempt, options)
}

/** 重跑最近一次来源（含上传图片；上传不会重新读取文件） */
function retry(): Promise<void> {
  const attempt = lastAttempt
  if (!attempt) return Promise.resolve()
  if (attempt.kind === 'text') return runText(attempt.query, { force: true })
  if (attempt.kind === 'url') return runByUrl(attempt.url, attempt.query, { force: true })
  return runByImage(attempt.image, attempt.query, { force: true })
}

/** 取消当前在途请求：不弹错误、不清空已有结果 */
function cancel(): void {
  invalidateActive()
}

/** 取消在途请求并清空全部状态（离开图像页时调用） */
function reset(): void {
  invalidateActive()
  results.value = []
  error.value = null
  elapsedMs.value = 0
  searched.value = false
  awaitingKey.value = false
  source.value = null
  query.value = ''
  lastAttempt = null
}

/**
 * 图像搜索单例：状态为模块级 ref，方法为普通函数。
 * 在任意组件中调用返回同一份状态。
 */
export function useImageSearch() {
  return {
    results,
    loading,
    error,
    elapsedMs,
    searched,
    awaitingKey,
    source,
    query,
    hasSession,
    runText,
    runByUrl,
    runByImage,
    retry,
    cancel,
    reset,
  }
}
