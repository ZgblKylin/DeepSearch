/**
 * 图像搜索的输入校验、文件读取与结果图片候选。
 *
 * 校验函数返回面向用户的简体中文提示；文件读取使用浏览器 FileReader。
 * 图像 UI 与搜索状态单例共用这里的规则，避免两侧限制不一致。
 */

import { countQueryChars } from '@/lib/query'
import type { ImageRegion, ImageResultImage } from '@/types'

/** 图像查询允许的最大 Unicode 字符数（按码点计数） */
export const IMAGE_QUERY_MAX_LENGTH = 10000

/** 单张图片允许的最大字节数（32 MiB） */
export const IMAGE_FILE_MAX_BYTES = 32 * 1024 * 1024

/** 图片链接允许的最大字符数 */
export const IMAGE_URL_MAX_LENGTH = 8192

/** 图片输入支持的 MIME 类型 */
export const IMAGE_ACCEPTED_MIME: readonly string[] = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']

/** `<input type="file" accept>` 属性值 */
export const IMAGE_ACCEPT_ATTR = IMAGE_ACCEPTED_MIME.join(',')

/** 图像查询校验结果 */
export interface ImageQueryValidation {
  valid: boolean
  /** 面向用户的行内提示；合法时为空串 */
  message: string
  /** 去除首尾空白后的 Unicode 字符数（按码点计数） */
  length: number
}

/** 图片链接 / 文件 / 区域校验结果 */
export interface ImageValidation {
  valid: boolean
  /** 面向用户的提示；合法时为空串 */
  message: string
}

/** 文件读取结果：base64 已去掉 data URL 前缀，可直接交给 API */
export interface ImageFileReadResult {
  dataUrl: string
  base64: string
  fileName: string
  size: number
}

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function mimeFromFileName(name: string): string {
  const match = /\.([a-z0-9]+)$/i.exec(name.trim())
  if (!match) return ''
  return MIME_BY_EXTENSION[match[1].toLowerCase()] ?? ''
}

/**
 * 校验图像查询文本。
 *
 * 字符数按 Unicode 码点计算（emoji 等代理对按 1 个字符计），首尾空白不计数。
 * @param required 为 false 时允许空查询（以图搜图的辅助文本）
 */
export function validateImageQuery(raw: string, required = true): ImageQueryValidation {
  const length = countQueryChars(asText(raw))
  if (length === 0) {
    return required
      ? { valid: false, message: '请输入图像搜索内容', length }
      : { valid: true, message: '', length }
  }
  if (length > IMAGE_QUERY_MAX_LENGTH) {
    return {
      valid: false,
      message: `搜索内容不能超过 ${IMAGE_QUERY_MAX_LENGTH} 个字符（当前 ${length} 个）`,
      length,
    }
  }
  return { valid: true, message: '', length }
}

/**
 * 校验图搜图的图片链接：http/https、含主机名、不带用户名或密码，长度不超过 8192。
 */
export function validateImageUrl(raw: string): ImageValidation {
  const value = asText(raw).trim()
  if (!value) return { valid: false, message: '请输入图片链接' }
  if (Array.from(value).length > IMAGE_URL_MAX_LENGTH) {
    return { valid: false, message: `图片链接不能超过 ${IMAGE_URL_MAX_LENGTH} 个字符` }
  }

  let url: URL
  try {
    url = new URL(value)
  } catch {
    return { valid: false, message: '图片链接格式不正确' }
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { valid: false, message: '图片链接仅支持 http 或 https 地址' }
  }
  if (!url.hostname) return { valid: false, message: '图片链接缺少主机名' }
  if (url.username || url.password) {
    return { valid: false, message: '图片链接不能包含用户名或密码' }
  }
  return { valid: true, message: '' }
}

/**
 * 校验图片文件：MIME 白名单（type 为空时按扩展名判定）、非空、不超过 32 MiB。
 */
export function validateImageFile(file: { type: string; name: string; size: number }): ImageValidation {
  const rawType = asText(file?.type).split(';')[0]?.trim().toLowerCase() ?? ''
  const name = asText(file?.name).trim()
  const type = rawType || mimeFromFileName(name)
  if (!IMAGE_ACCEPTED_MIME.includes(type)) {
    return { valid: false, message: '仅支持 JPEG、PNG、GIF、WebP 格式的图片' }
  }

  const size = typeof file?.size === 'number' && Number.isFinite(file.size) ? file.size : 0
  if (size <= 0) return { valid: false, message: '图片文件为空，请重新选择' }
  if (size > IMAGE_FILE_MAX_BYTES) return { valid: false, message: '图片文件不能超过 32 MB' }
  return { valid: true, message: '' }
}

/**
 * 校验图搜图的裁剪区域。
 *
 * 坐标为 0–1 的相对值，要求右下角严格大于左上角；省略或传 null 表示全图。
 */
export function validateImageRegion(region?: ImageRegion | null): ImageValidation {
  if (region === undefined || region === null) return { valid: true, message: '' }
  if (typeof region !== 'object' || Array.isArray(region)) {
    return { valid: false, message: '裁剪区域格式不正确' }
  }
  const values = [region.x_min, region.y_min, region.x_max, region.y_max]
  if (values.some((value) => typeof value !== 'number' || !Number.isFinite(value))) {
    return { valid: false, message: '裁剪区域坐标必须是数字' }
  }
  if (values.some((value) => value < 0 || value > 1)) {
    return { valid: false, message: '裁剪区域坐标必须在 0 到 1 之间' }
  }
  if (region.x_max <= region.x_min || region.y_max <= region.y_min) {
    return { valid: false, message: '裁剪区域无效：右下角坐标必须大于左上角坐标' }
  }
  return { valid: true, message: '' }
}

/**
 * 去掉 data URL 的 `data:<mime>;base64,` 前缀，返回可直接交给 API 的纯 Base64。
 * 不带该前缀的字符串原样返回（仅去除首尾空白）。
 */
export function stripBase64DataUrl(value: string): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (!/^data:[^,]*;base64,/i.test(trimmed)) return trimmed
  return trimmed.slice(trimmed.indexOf(',') + 1)
}

/**
 * 读取本地图片文件并返回 data URL 与纯 Base64。
 * 读取失败时以带中文提示的 Error 拒绝。
 */
export function readImageFileAsDataUrl(file: File): Promise<ImageFileReadResult> {
  return new Promise((resolve, reject) => {
    const fail = (): void => reject(new Error('读取图片失败，请重新选择文件'))
    if (typeof FileReader === 'undefined') {
      reject(new Error('当前浏览器不支持读取本地文件'))
      return
    }

    let reader: FileReader
    try {
      reader = new FileReader()
    } catch {
      fail()
      return
    }

    reader.onerror = () => fail()
    reader.onabort = () => reject(new Error('读取图片已取消'))
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : ''
      const base64 = stripBase64DataUrl(dataUrl)
      if (!dataUrl || !base64) {
        fail()
        return
      }
      resolve({
        dataUrl,
        base64,
        fileName: typeof file?.name === 'string' ? file.name : '',
        size: typeof file?.size === 'number' ? file.size : 0,
      })
    }

    try {
      reader.readAsDataURL(file)
    } catch {
      fail()
    }
  })
}

/** 是否为含主机名的 http(s) URL（结果图片外链的通用合法性判断） */
export function isHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (!trimmed) return false
  try {
    const url = new URL(trimmed)
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.length > 0
  } catch {
    return false
  }
}

/** 是否为 https URL（CSP 只放行 https 图片时供 UI 过滤） */
export function isHttpsUrl(value: unknown): value is string {
  if (!isHttpUrl(value)) return false
  try {
    return new URL(value.trim()).protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * 收集一条图像结果可用的图片地址：thumbnail_url → url → originurl。
 * 仅保留合法的 http(s) URL 并按出现顺序去重。
 */
export function imageResultCandidates(
  image: Partial<ImageResultImage> | null | undefined,
): string[] {
  if (!image || typeof image !== 'object') return []
  const candidates: string[] = []
  const seen = new Set<string>()
  for (const key of ['thumbnail_url', 'url', 'originurl'] as const) {
    const value = image[key]
    if (typeof value !== 'string') continue
    const trimmed = value.trim()
    if (!trimmed || seen.has(trimmed) || !isHttpUrl(trimmed)) continue
    seen.add(trimmed)
    candidates.push(trimmed)
  }
  return candidates
}
