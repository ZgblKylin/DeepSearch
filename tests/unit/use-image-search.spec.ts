import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { useImageSearch } from '@/composables/useImageSearch'
import { searchImages } from '@/lib/api'
import type { ImageSearchRequest } from '@/lib/api'
import { ApiError } from '@/lib/errors'
import { useSettings } from '@/stores/settings'
import { useUi } from '@/stores/ui'
import { useUsage } from '@/stores/usage'
import type { ImageSearchResult } from '@/types'

/**
 * 图像搜索状态单例：
 * - 无 Key 时进入 awaitingKey，保存 Key 后自动继续；重置后排队请求作废；
 * - 文搜图 / 图搜图 URL / 上传图片三条链路与用量记录；
 * - 本地校验不请求、不弹全局错误；接口失败归一化并保留页内错误；
 * - 重试、强制刷新、同来源复用、过期响应丢弃、取消与重置。
 *
 * 网络层 `@/lib/api` 的 `searchImages` 被 mock，其余导出保留真实实现。
 */
vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return { ...actual, searchImages: vi.fn() }
})

const mockedSearchImages = vi.mocked(searchImages)
const settingsStore = useSettings()
const uiStore = useUi()
const usageStore = useUsage()
const imageSearch = useImageSearch()

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function makeImageResult(overrides: Partial<ImageSearchResult> = {}): ImageSearchResult {
  return {
    image: {
      originurl: 'https://origin.example.com/cat.jpg',
      image_alt: '一只橘猫',
      url: 'https://img.example.com/cat.jpg',
      thumbnail_url: 'https://thumb.example.com/cat.jpg',
    },
    rerank_score: 0.9,
    title: '一只橘猫',
    url: 'https://example.com/cat',
    snippet: '示例摘要',
    summary: '',
    site_name: '示例站点',
    site_icon: '',
    date: '2026-12-01',
    authority: 4,
    ...overrides,
  }
}

function requestAt(index: number): ImageSearchRequest {
  const call = mockedSearchImages.mock.calls[index]
  if (!call) throw new Error(`searchImages 未被调用：${index}`)
  return call[1]
}

function bodyOf(request: ImageSearchRequest): Record<string, unknown> {
  return request as unknown as Record<string, unknown>
}

beforeEach(() => {
  mockedSearchImages.mockReset()
  imageSearch.reset()
  settingsStore.resetAll()
  usageStore.resetUsage()
  uiStore.closeApiKeyModal()
  uiStore.closeErrorModal()
  uiStore.dismissToast()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('无 Key 与 awaitingKey', () => {
  it('无 Key 时 runText 进入 awaitingKey 并打开 Key 弹窗，不请求也不进入 loading', async () => {
    const pending = imageSearch.runText('  橘猫  ')

    expect(imageSearch.awaitingKey.value).toBe(true)
    expect(imageSearch.loading.value).toBe(false)
    expect(imageSearch.searched.value).toBe(false)
    expect(imageSearch.source.value).toEqual({ kind: 'text', query: '橘猫' })
    expect(imageSearch.query.value).toBe('橘猫')
    expect(imageSearch.hasSession.value).toBe(true)
    expect(uiStore.apiKeyModal.open).toBe(true)
    expect(mockedSearchImages).not.toHaveBeenCalled()
    expect(usageStore.usage.searches).toBe(0)
    await pending
  })

  it('关闭 Key 弹窗后保持 awaitingKey 与来源，供界面显示 KeyRequiredState', () => {
    void imageSearch.runText('橘猫')
    uiStore.closeApiKeyModal()

    expect(uiStore.apiKeyModal.open).toBe(false)
    expect(imageSearch.awaitingKey.value).toBe(true)
    expect(imageSearch.loading.value).toBe(false)
    expect(imageSearch.hasSession.value).toBe(true)
    expect(imageSearch.source.value).toEqual({ kind: 'text', query: '橘猫' })
    expect(mockedSearchImages).not.toHaveBeenCalled()
  })

  it('保存 Key 后自动继续被拦截的搜索', async () => {
    mockedSearchImages.mockResolvedValueOnce([makeImageResult()])

    void imageSearch.runText('橘猫')
    expect(mockedSearchImages).not.toHaveBeenCalled()

    uiStore.saveApiKey('sk-image-key')
    await flushPromises()

    expect(mockedSearchImages).toHaveBeenCalledTimes(1)
    const [apiKey, request] = mockedSearchImages.mock.calls[0]!
    expect(apiKey).toBe('sk-image-key')
    expect(request).toMatchObject({
      type: 'text_to_image',
      query: '橘猫',
      count: settingsStore.settings.resultCount,
    })
    expect(imageSearch.awaitingKey.value).toBe(false)
    expect(imageSearch.loading.value).toBe(false)
    expect(imageSearch.searched.value).toBe(true)
    expect(imageSearch.results.value).toHaveLength(1)
    expect(imageSearch.error.value).toBeNull()
    expect(uiStore.apiKeyModal.open).toBe(false)
    expect(usageStore.usage.searches).toBe(1)
  })

  it('保存 Key 排队期间 reset，原请求作废且不发起', async () => {
    void imageSearch.runText('橘猫')
    uiStore.saveApiKey('sk-image-key')
    imageSearch.reset()
    await flushPromises()

    expect(mockedSearchImages).not.toHaveBeenCalled()
    expect(imageSearch.awaitingKey.value).toBe(false)
    expect(imageSearch.hasSession.value).toBe(false)
    expect(imageSearch.source.value).toBeNull()
    expect(usageStore.usage.searches).toBe(0)
  })

  it('界面使用 openApiKeyModal(() => retry()) 时，保存 Key 后重跑最近来源', async () => {
    mockedSearchImages.mockResolvedValueOnce([makeImageResult()])
    void imageSearch.runText('橘猫')
    uiStore.closeApiKeyModal()
    expect(imageSearch.awaitingKey.value).toBe(true)

    uiStore.openApiKeyModal(() => imageSearch.retry())
    expect(uiStore.apiKeyModal.open).toBe(true)
    uiStore.saveApiKey('sk-image-key')
    await flushPromises()

    expect(mockedSearchImages).toHaveBeenCalledTimes(1)
    expect(requestAt(0)).toMatchObject({ type: 'text_to_image', query: '橘猫' })
    expect(imageSearch.results.value).toHaveLength(1)
    expect(imageSearch.awaitingKey.value).toBe(false)
    expect(imageSearch.loading.value).toBe(false)
  })
})

describe('文搜图成功与计量', () => {
  it('成功写入结果、耗时、来源，并按设置条数请求与记录用量', async () => {
    settingsStore.update({ apiKey: 'sk-test', resultCount: 12 })
    mockedSearchImages.mockResolvedValueOnce([
      makeImageResult(),
      makeImageResult({ title: '第二张', url: 'https://example.com/second' }),
    ])

    await imageSearch.runText('  橘猫  ')

    expect(mockedSearchImages).toHaveBeenCalledTimes(1)
    const [key, request] = mockedSearchImages.mock.calls[0]!
    expect(key).toBe('sk-test')
    expect(request).toMatchObject({ type: 'text_to_image', query: '橘猫', count: 12 })
    if (request.type === 'text_to_image') {
      expect(request.signal).toBeInstanceOf(AbortSignal)
    }
    expect(imageSearch.results.value).toHaveLength(2)
    expect(imageSearch.results.value[1]?.title).toBe('第二张')
    expect(imageSearch.loading.value).toBe(false)
    expect(imageSearch.error.value).toBeNull()
    expect(imageSearch.searched.value).toBe(true)
    expect(imageSearch.awaitingKey.value).toBe(false)
    expect(imageSearch.elapsedMs.value).toBeGreaterThanOrEqual(0)
    expect(imageSearch.source.value).toEqual({ kind: 'text', query: '橘猫' })
    expect(imageSearch.query.value).toBe('橘猫')
    expect(imageSearch.hasSession.value).toBe(true)
    expect(usageStore.usage.searches).toBe(1)
    expect(usageStore.usage.searchBillable).toBe(1)
    expect(usageStore.usage.searchCost).toBeCloseTo(0.005, 12)
  })

  it('空结果也调用 recordSearch(0)：只记成功次数不计费', async () => {
    settingsStore.update({ apiKey: 'sk-test' })
    mockedSearchImages.mockResolvedValueOnce([])

    await imageSearch.runText('没有结果的查询')

    expect(imageSearch.results.value).toEqual([])
    expect(imageSearch.searched.value).toBe(true)
    expect(imageSearch.loading.value).toBe(false)
    expect(imageSearch.error.value).toBeNull()
    expect(usageStore.usage.searches).toBe(1)
    expect(usageStore.usage.searchBillable).toBe(0)
    expect(usageStore.usage.searchCost).toBe(0)
  })

  it('空查询只写本地 invalid_query 错误，不请求、不弹全局错误弹窗', async () => {
    settingsStore.update({ apiKey: 'sk-test' })

    await imageSearch.runText('   ')

    expect(mockedSearchImages).not.toHaveBeenCalled()
    expect(imageSearch.error.value).toBeInstanceOf(ApiError)
    expect(imageSearch.error.value).toMatchObject({
      code: 'invalid_query',
      status: null,
      context: 'image',
    })
    expect(imageSearch.error.value?.message).toContain('请输入')
    expect(imageSearch.loading.value).toBe(false)
    expect(imageSearch.searched.value).toBe(true)
    expect(imageSearch.results.value).toEqual([])
    expect(imageSearch.hasSession.value).toBe(true)
    expect(uiStore.errorModal.open).toBe(false)
    expect(usageStore.usage.searches).toBe(0)
  })

  it('超长查询按码点判定，只写本地 invalid_query 错误', async () => {
    settingsStore.update({ apiKey: 'sk-test' })
    const tooLong = '😀'.repeat(10001)

    await imageSearch.runText(tooLong)

    expect(mockedSearchImages).not.toHaveBeenCalled()
    expect(imageSearch.error.value?.code).toBe('invalid_query')
    expect(imageSearch.error.value?.context).toBe('image')
    expect(imageSearch.error.value?.message).toContain('10000')
    expect(uiStore.errorModal.open).toBe(false)
    expect(usageStore.usage.searches).toBe(0)
  })

  it('记录成功请求的耗时', async () => {
    vi.useFakeTimers()
    try {
      settingsStore.update({ apiKey: 'sk-test' })
      const gate = deferred<ImageSearchResult[]>()
      mockedSearchImages.mockReturnValueOnce(gate.promise)

      const running = imageSearch.runText('橘猫')
      await vi.advanceTimersByTimeAsync(120)
      expect(imageSearch.loading.value).toBe(true)
      gate.resolve([makeImageResult()])
      await running

      expect(imageSearch.elapsedMs.value).toBe(120)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('图搜图：图片链接与上传图片', () => {
  it('runByUrl 发送 image.url 与辅助 query，并记录来源', async () => {
    settingsStore.update({ apiKey: 'sk-test', resultCount: 7 })
    mockedSearchImages.mockResolvedValueOnce([makeImageResult()])

    await imageSearch.runByUrl('  https://example.com/cat.jpg  ', '  相似猫  ')

    expect(mockedSearchImages).toHaveBeenCalledTimes(1)
    const request = requestAt(0)
    expect(request).toMatchObject({
      type: 'image_to_image',
      query: '相似猫',
      count: 7,
      image: { url: 'https://example.com/cat.jpg' },
    })
    expect(bodyOf(request)).not.toHaveProperty('region')
    expect((request as { image: Record<string, unknown> }).image).not.toHaveProperty('base64')
    expect(imageSearch.source.value).toEqual({
      kind: 'url',
      query: '相似猫',
      previewUrl: 'https://example.com/cat.jpg',
    })
    expect(imageSearch.query.value).toBe('相似猫')
    expect(imageSearch.results.value).toHaveLength(1)
    expect(imageSearch.searched.value).toBe(true)
  })

  it('runByUrl 未提供辅助文本时请求不带 query', async () => {
    settingsStore.update({ apiKey: 'sk-test' })
    mockedSearchImages.mockResolvedValueOnce([makeImageResult()])

    await imageSearch.runByUrl('https://example.com/cat.jpg')

    expect(bodyOf(requestAt(0))).not.toHaveProperty('query')
    expect(imageSearch.source.value).toEqual({
      kind: 'url',
      query: '',
      previewUrl: 'https://example.com/cat.jpg',
    })
    expect(imageSearch.query.value).toBe('')
  })

  it('runByUrl 的非法链接只写本地 invalid_url 错误，不请求', async () => {
    settingsStore.update({ apiKey: 'sk-test' })

    await imageSearch.runByUrl('javascript:alert(1)', '辅助')

    expect(mockedSearchImages).not.toHaveBeenCalled()
    expect(imageSearch.error.value).toBeInstanceOf(ApiError)
    expect(imageSearch.error.value).toMatchObject({
      code: 'invalid_url',
      context: 'image',
      status: null,
    })
    expect(imageSearch.error.value?.message).toContain('http')
    expect(imageSearch.loading.value).toBe(false)
    expect(imageSearch.searched.value).toBe(true)
    expect(uiStore.errorModal.open).toBe(false)
    expect(imageSearch.hasSession.value).toBe(true)
  })

  it('图搜图的辅助文本超过 10000 字符时只写本地 invalid_query 错误', async () => {
    settingsStore.update({ apiKey: 'sk-test' })
    await imageSearch.runByUrl('https://example.com/cat.jpg', '猫'.repeat(10001))

    expect(mockedSearchImages).not.toHaveBeenCalled()
    expect(imageSearch.error.value).toMatchObject({ code: 'invalid_query', context: 'image' })
    expect(uiStore.errorModal.open).toBe(false)
  })

  it('runByImage 只发送纯 base64，dataUrl 作为预览并保留 fileName', async () => {
    settingsStore.update({ apiKey: 'sk-test', resultCount: 9 })
    mockedSearchImages.mockResolvedValueOnce([makeImageResult()])
    const base64 = btoa('fake-image-bytes')
    const dataUrl = `data:image/png;base64,${base64}`

    await imageSearch.runByImage({ base64, dataUrl, fileName: 'cat.png' }, '  更多相似  ')

    expect(mockedSearchImages).toHaveBeenCalledTimes(1)
    const request = requestAt(0)
    expect(request).toMatchObject({
      type: 'image_to_image',
      query: '更多相似',
      count: 9,
      image: { base64 },
    })
    expect((request as { image: { base64: string } }).image.base64.startsWith('data:')).toBe(false)
    expect(bodyOf(request)).not.toHaveProperty('region')
    expect((request as { image: Record<string, unknown> }).image).not.toHaveProperty('url')
    expect(imageSearch.source.value).toEqual({
      kind: 'file',
      query: '更多相似',
      previewUrl: dataUrl,
      fileName: 'cat.png',
    })
    expect(imageSearch.query.value).toBe('更多相似')
    expect(imageSearch.results.value).toHaveLength(1)
  })

  it('runByImage 收到带 data URL 前缀的 base64 时也会剥离，空辅助文本不带 query', async () => {
    settingsStore.update({ apiKey: 'sk-test' })
    mockedSearchImages.mockResolvedValueOnce([makeImageResult()])
    const base64 = btoa('fake-image-bytes')
    const dataUrl = `data:image/png;base64,${base64}`

    await imageSearch.runByImage({ base64: dataUrl, dataUrl, fileName: 'cat.png' })

    const request = requestAt(0)
    expect(request).toMatchObject({ type: 'image_to_image', image: { base64 } })
    expect(bodyOf(request)).not.toHaveProperty('query')
    expect((request as { image: Record<string, unknown> }).image.base64).toBe(base64)
    expect(imageSearch.source.value).toEqual({
      kind: 'file',
      query: '',
      previewUrl: dataUrl,
      fileName: 'cat.png',
    })
    expect(imageSearch.query.value).toBe('')
  })

  it('runByImage 的空图片数据只写本地 invalid_image 错误，不请求', async () => {
    settingsStore.update({ apiKey: 'sk-test' })

    await imageSearch.runByImage({ base64: '   ', dataUrl: 'data:image/png;base64,' })

    expect(mockedSearchImages).not.toHaveBeenCalled()
    expect(imageSearch.error.value).toMatchObject({
      code: 'invalid_image',
      context: 'image',
      status: null,
    })
    expect(imageSearch.error.value?.message).toContain('图片')
    expect(imageSearch.loading.value).toBe(false)
    expect(imageSearch.searched.value).toBe(true)
    expect(uiStore.errorModal.open).toBe(false)
  })
})

describe('失败、重试与强制刷新', () => {
  it('接口失败保留 error，调用 showError 且标题为图片搜索失败', async () => {
    settingsStore.update({ apiKey: 'sk-test' })
    const apiError = new ApiError({
      status: 500,
      code: 'server_error',
      message: '服务暂时不可用',
      context: 'image',
    })
    mockedSearchImages.mockRejectedValueOnce(apiError)

    await imageSearch.runText('橘猫')

    expect(imageSearch.error.value).toBe(apiError)
    expect(imageSearch.error.value?.context).toBe('image')
    expect(imageSearch.loading.value).toBe(false)
    expect(imageSearch.searched.value).toBe(true)
    expect(imageSearch.results.value).toEqual([])
    expect(imageSearch.elapsedMs.value).toBeGreaterThanOrEqual(0)
    expect(uiStore.errorModal.open).toBe(true)
    expect(uiStore.errorModal.title).toBe('图片搜索失败')
    expect(uiStore.errorModal.error).toBe(apiError)
    expect(usageStore.usage.searches).toBe(0)
  })

  it('未知异常归一化为带 image 上下文的 ApiError 并显示错误弹窗', async () => {
    settingsStore.update({ apiKey: 'sk-test' })
    mockedSearchImages.mockRejectedValueOnce(new Error('socket closed'))

    await imageSearch.runText('橘猫')

    expect(imageSearch.error.value).toBeInstanceOf(ApiError)
    expect(imageSearch.error.value).toMatchObject({
      code: 'network_error',
      context: 'image',
      status: null,
    })
    expect(imageSearch.error.value?.message).toContain('socket closed')
    expect(imageSearch.error.value?.message).toContain('网络')
    expect(uiStore.errorModal.open).toBe(true)
    expect(uiStore.errorModal.title).toBe('图片搜索失败')
    expect(usageStore.usage.searches).toBe(0)
  })

  it('retry 重跑最近一次文本来源，成功后清除错误并计入用量', async () => {
    settingsStore.update({ apiKey: 'sk-test' })
    mockedSearchImages.mockRejectedValueOnce(
      new ApiError({ status: 503, code: 'unavailable', message: '服务暂不可用', context: 'image' }),
    )
    await imageSearch.runText('  橘猫  ')
    expect(imageSearch.error.value).not.toBeNull()
    uiStore.closeErrorModal()

    mockedSearchImages.mockResolvedValueOnce([makeImageResult()])
    await imageSearch.retry()

    expect(mockedSearchImages).toHaveBeenCalledTimes(2)
    expect(requestAt(1)).toMatchObject({
      type: 'text_to_image',
      query: '橘猫',
      count: settingsStore.settings.resultCount,
    })
    expect(imageSearch.error.value).toBeNull()
    expect(imageSearch.results.value).toHaveLength(1)
    expect(imageSearch.searched.value).toBe(true)
    expect(imageSearch.loading.value).toBe(false)
    expect(usageStore.usage.searches).toBe(1)
  })

  it('retry 对图片链接来源复用 URL 与辅助文本', async () => {
    settingsStore.update({ apiKey: 'sk-test' })
    mockedSearchImages.mockRejectedValueOnce(new Error('网络断开'))
    await imageSearch.runByUrl('https://example.com/cat.jpg', '相似猫')
    expect(imageSearch.error.value).not.toBeNull()
    uiStore.closeErrorModal()

    mockedSearchImages.mockResolvedValueOnce([makeImageResult()])
    await imageSearch.retry()

    expect(mockedSearchImages).toHaveBeenCalledTimes(2)
    expect(requestAt(1)).toMatchObject({
      type: 'image_to_image',
      query: '相似猫',
      image: { url: 'https://example.com/cat.jpg' },
    })
    expect(imageSearch.results.value).toHaveLength(1)
    expect(imageSearch.source.value).toEqual({
      kind: 'url',
      query: '相似猫',
      previewUrl: 'https://example.com/cat.jpg',
    })
  })

  it('retry 对上传图片来源复用内存中的 base64 / dataUrl，不重新读取文件', async () => {
    settingsStore.update({ apiKey: 'sk-test' })
    const base64 = btoa('fake-image-bytes')
    const dataUrl = `data:image/png;base64,${base64}`
    mockedSearchImages.mockRejectedValueOnce(
      new ApiError({ status: 500, code: 'server_error', message: '服务暂时不可用', context: 'image' }),
    )
    await imageSearch.runByImage({ base64, dataUrl, fileName: 'cat.png' }, '辅助文本')
    const firstRequest = requestAt(0)
    uiStore.closeErrorModal()

    mockedSearchImages.mockResolvedValueOnce([makeImageResult()])
    await imageSearch.retry()

    expect(mockedSearchImages).toHaveBeenCalledTimes(2)
    const retried = requestAt(1)
    expect(retried).toMatchObject({
      type: 'image_to_image',
      query: '辅助文本',
      image: { base64 },
    })
    if (firstRequest.type === 'image_to_image' && retried.type === 'image_to_image') {
      expect(retried.signal).not.toBe(firstRequest.signal)
      expect(retried.image).not.toHaveProperty('url')
    }
    expect(imageSearch.results.value).toHaveLength(1)
    expect(imageSearch.source.value).toEqual({
      kind: 'file',
      query: '辅助文本',
      previewUrl: dataUrl,
      fileName: 'cat.png',
    })
  })

  it('没有可重试来源时 retry 不请求', async () => {
    settingsStore.update({ apiKey: 'sk-test' })
    await imageSearch.retry()
    expect(mockedSearchImages).not.toHaveBeenCalled()
    expect(imageSearch.hasSession.value).toBe(false)
  })

  it('force=true 时相同来源重新请求，加载期间清空旧结果', async () => {
    settingsStore.update({ apiKey: 'sk-test' })
    mockedSearchImages.mockResolvedValueOnce([makeImageResult({ title: '第一次' })])
    await imageSearch.runText('橘猫')
    expect(imageSearch.results.value[0]?.title).toBe('第一次')

    const gate = deferred<ImageSearchResult[]>()
    mockedSearchImages.mockReturnValueOnce(gate.promise)
    const running = imageSearch.runText('橘猫', { force: true })

    expect(mockedSearchImages).toHaveBeenCalledTimes(2)
    expect(imageSearch.loading.value).toBe(true)
    expect(imageSearch.searched.value).toBe(false)
    expect(imageSearch.results.value).toEqual([])

    gate.resolve([makeImageResult({ title: '刷新后的结果' })])
    await running

    expect(imageSearch.results.value[0]?.title).toBe('刷新后的结果')
    expect(imageSearch.loading.value).toBe(false)
    expect(imageSearch.searched.value).toBe(true)
    expect(usageStore.usage.searches).toBe(2)
  })

  it('非 force 时同一来源已搜索过则直接返回，不重复请求', async () => {
    settingsStore.update({ apiKey: 'sk-test' })
    mockedSearchImages.mockResolvedValueOnce([makeImageResult()])
    await imageSearch.runText('橘猫')
    await imageSearch.runText('  橘猫  ')
    expect(mockedSearchImages).toHaveBeenCalledTimes(1)
    expect(usageStore.usage.searches).toBe(1)
  })

  it('非 force 时同一来源正在加载则复用进行中的请求', async () => {
    settingsStore.update({ apiKey: 'sk-test' })
    const gate = deferred<ImageSearchResult[]>()
    mockedSearchImages.mockReturnValueOnce(gate.promise)

    const first = imageSearch.runText('橘猫')
    const second = imageSearch.runText('橘猫')
    expect(mockedSearchImages).toHaveBeenCalledTimes(1)
    expect(imageSearch.loading.value).toBe(true)

    gate.resolve([makeImageResult()])
    await Promise.all([first, second])

    expect(imageSearch.results.value).toHaveLength(1)
    expect(imageSearch.loading.value).toBe(false)
    expect(usageStore.usage.searches).toBe(1)
  })
})

describe('过期响应、取消与重置', () => {
  it('不同来源的新请求中止旧请求并切换 source/query，旧响应迟到被丢弃', async () => {
    settingsStore.update({ apiKey: 'sk-test' })
    const firstGate = deferred<ImageSearchResult[]>()
    const secondGate = deferred<ImageSearchResult[]>()
    mockedSearchImages
      .mockReturnValueOnce(firstGate.promise)
      .mockReturnValueOnce(secondGate.promise)

    const first = imageSearch.runText('猫')
    const firstRequest = requestAt(0)
    const second = imageSearch.runText('狗')
    const secondRequest = requestAt(1)

    expect(firstRequest.signal?.aborted).toBe(true)
    expect(secondRequest.signal?.aborted).toBe(false)
    expect(imageSearch.query.value).toBe('狗')
    expect(imageSearch.source.value).toEqual({ kind: 'text', query: '狗' })

    secondGate.resolve([makeImageResult({ title: '狗的结果' })])
    await second
    expect(imageSearch.results.value[0]?.title).toBe('狗的结果')

    firstGate.resolve([makeImageResult({ title: '猫的结果' })])
    await first
    expect(imageSearch.results.value[0]?.title).toBe('狗的结果')
    expect(imageSearch.loading.value).toBe(false)
    expect(usageStore.usage.searches).toBe(1)
  })

  it('旧请求迟到的失败被丢弃，不覆盖结果也不弹错', async () => {
    settingsStore.update({ apiKey: 'sk-test' })
    const oldGate = deferred<ImageSearchResult[]>()
    mockedSearchImages
      .mockReturnValueOnce(oldGate.promise)
      .mockResolvedValueOnce([makeImageResult()])

    const oldRun = imageSearch.runText('旧查询')
    const newRun = imageSearch.runText('新查询')
    await newRun
    expect(imageSearch.results.value).toHaveLength(1)

    oldGate.reject(
      new ApiError({ status: 500, code: 'old_error', message: '旧请求失败', context: 'image' }),
    )
    await oldRun

    expect(imageSearch.results.value).toHaveLength(1)
    expect(imageSearch.error.value).toBeNull()
    expect(imageSearch.loading.value).toBe(false)
    expect(uiStore.errorModal.open).toBe(false)
    expect(imageSearch.source.value).toEqual({ kind: 'text', query: '新查询' })
  })

  it('cancel 在空闲时不清空已有结果', async () => {
    settingsStore.update({ apiKey: 'sk-test' })
    mockedSearchImages.mockResolvedValueOnce([makeImageResult()])
    await imageSearch.runText('橘猫')
    expect(imageSearch.results.value).toHaveLength(1)

    imageSearch.cancel()

    expect(imageSearch.results.value).toHaveLength(1)
    expect(imageSearch.error.value).toBeNull()
    expect(imageSearch.hasSession.value).toBe(true)
  })

  it('cancel 中止在途请求、停止 loading 且静默，不弹错也不写结果', async () => {
    settingsStore.update({ apiKey: 'sk-test' })
    const gate = deferred<ImageSearchResult[]>()
    mockedSearchImages.mockReturnValueOnce(gate.promise)

    const running = imageSearch.runText('橘猫')
    const signal = requestAt(0).signal
    expect(signal?.aborted).toBe(false)
    expect(imageSearch.loading.value).toBe(true)

    imageSearch.cancel()

    expect(signal?.aborted).toBe(true)
    expect(imageSearch.loading.value).toBe(false)
    expect(imageSearch.error.value).toBeNull()
    expect(uiStore.errorModal.open).toBe(false)

    gate.reject(new DOMException('The operation was aborted.', 'AbortError'))
    await running

    expect(imageSearch.loading.value).toBe(false)
    expect(imageSearch.error.value).toBeNull()
    expect(uiStore.errorModal.open).toBe(false)
    expect(imageSearch.results.value).toEqual([])
    expect(imageSearch.hasSession.value).toBe(false)
    expect(imageSearch.source.value).toEqual({ kind: 'text', query: '橘猫' })
    expect(usageStore.usage.searches).toBe(0)
  })

  it('首次搜索在途时 cancel：回到空闲且同输入可重新非强制请求', async () => {
    settingsStore.update({ apiKey: 'sk-test' })
    const gate = deferred<ImageSearchResult[]>()
    mockedSearchImages.mockReturnValueOnce(gate.promise)

    const running = imageSearch.runText('橘猫')
    expect(imageSearch.loading.value).toBe(true)
    expect(imageSearch.hasSession.value).toBe(true)

    imageSearch.cancel()
    gate.reject(new DOMException('The operation was aborted.', 'AbortError'))
    await running

    expect(imageSearch.loading.value).toBe(false)
    expect(imageSearch.searched.value).toBe(false)
    expect(imageSearch.error.value).toBeNull()
    expect(imageSearch.results.value).toEqual([])
    expect(imageSearch.awaitingKey.value).toBe(false)
    expect(imageSearch.hasSession.value).toBe(false)
    expect(imageSearch.source.value).toEqual({ kind: 'text', query: '橘猫' })

    // 没有 searched 标记可复用：非 force 的同输入也重新请求
    mockedSearchImages.mockResolvedValueOnce([makeImageResult()])
    await imageSearch.runText('橘猫')

    expect(mockedSearchImages).toHaveBeenCalledTimes(2)
    expect(requestAt(1)).toMatchObject({ type: 'text_to_image', query: '橘猫' })
    expect(imageSearch.results.value).toHaveLength(1)
    expect(imageSearch.hasSession.value).toBe(true)
    expect(usageStore.usage.searches).toBe(1)
  })

  it('reset 取消在途请求并清空全部状态，迟到响应不写回', async () => {
    settingsStore.update({ apiKey: 'sk-test' })
    const gate = deferred<ImageSearchResult[]>()
    mockedSearchImages.mockReturnValueOnce(gate.promise)

    const running = imageSearch.runText('橘猫')
    const signal = requestAt(0).signal
    expect(imageSearch.loading.value).toBe(true)
    expect(imageSearch.hasSession.value).toBe(true)

    imageSearch.reset()

    expect(signal?.aborted).toBe(true)
    expect(imageSearch.results.value).toEqual([])
    expect(imageSearch.error.value).toBeNull()
    expect(imageSearch.loading.value).toBe(false)
    expect(imageSearch.searched.value).toBe(false)
    expect(imageSearch.awaitingKey.value).toBe(false)
    expect(imageSearch.elapsedMs.value).toBe(0)
    expect(imageSearch.source.value).toBeNull()
    expect(imageSearch.query.value).toBe('')
    expect(imageSearch.hasSession.value).toBe(false)

    gate.resolve([makeImageResult()])
    await running

    expect(imageSearch.results.value).toEqual([])
    expect(imageSearch.searched.value).toBe(false)
    expect(imageSearch.hasSession.value).toBe(false)
    expect(usageStore.usage.searches).toBe(0)
    expect(uiStore.apiKeyModal.open).toBe(false)
    expect(uiStore.errorModal.open).toBe(false)
  })

  it('reset 清空失败后的 error / source / query', async () => {
    settingsStore.update({ apiKey: 'sk-test' })
    mockedSearchImages.mockRejectedValueOnce(
      new ApiError({ status: 500, code: 'server_error', message: '失败', context: 'image' }),
    )
    await imageSearch.runText('失败')
    expect(imageSearch.error.value).not.toBeNull()
    expect(imageSearch.hasSession.value).toBe(true)

    imageSearch.reset()

    expect(imageSearch.error.value).toBeNull()
    expect(imageSearch.searched.value).toBe(false)
    expect(imageSearch.hasSession.value).toBe(false)
    expect(imageSearch.source.value).toBeNull()
    expect(imageSearch.query.value).toBe('')
  })
})

describe('hasSession', () => {
  it('覆盖 awaitingKey / loading / searched / error，并在 reset 后归零', async () => {
    expect(imageSearch.hasSession.value).toBe(false)

    void imageSearch.runText('猫')
    expect(imageSearch.awaitingKey.value).toBe(true)
    expect(imageSearch.hasSession.value).toBe(true)
    imageSearch.reset()
    expect(imageSearch.hasSession.value).toBe(false)

    settingsStore.update({ apiKey: 'sk-test' })
    const gate = deferred<ImageSearchResult[]>()
    mockedSearchImages.mockReturnValueOnce(gate.promise)
    const running = imageSearch.runText('猫')
    expect(imageSearch.loading.value).toBe(true)
    expect(imageSearch.hasSession.value).toBe(true)
    gate.resolve([])
    await running
    expect(imageSearch.loading.value).toBe(false)
    expect(imageSearch.searched.value).toBe(true)
    expect(imageSearch.hasSession.value).toBe(true)
    imageSearch.reset()
    expect(imageSearch.hasSession.value).toBe(false)

    mockedSearchImages.mockRejectedValueOnce(
      new ApiError({ status: 500, code: 'server_error', message: '失败', context: 'image' }),
    )
    await imageSearch.runText('失败')
    expect(imageSearch.error.value).not.toBeNull()
    expect(imageSearch.hasSession.value).toBe(true)
    imageSearch.reset()
    expect(imageSearch.hasSession.value).toBe(false)
  })
})
