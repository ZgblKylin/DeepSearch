import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  IMAGE_ACCEPT_ATTR,
  IMAGE_ACCEPTED_MIME,
  IMAGE_FILE_MAX_BYTES,
  IMAGE_QUERY_MAX_LENGTH,
  IMAGE_URL_MAX_LENGTH,
  imageResultCandidates,
  isHttpUrl,
  isHttpsUrl,
  readImageFileAsDataUrl,
  stripBase64DataUrl,
  validateImageFile,
  validateImageQuery,
  validateImageRegion,
  validateImageUrl,
 } from '@/lib/imageSearch'
import {
  MAX_IMAGE_SEARCH_HISTORY,
  addImageSearchHistory,
  clearImageSearchHistory,
  readImageSearchHistory,
 } from '@/lib/imageSearchHistory'
import { STORAGE_KEYS } from '@/lib/storage'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('validateImageQuery', () => {
  it('必填查询去除首尾空白后按码点计数', () => {
    const empty = validateImageQuery('   ')
    expect(empty.valid).toBe(false)
    expect(empty.length).toBe(0)
    expect(empty.message).toContain('请输入')

    const valid = validateImageQuery('  橘猫  ')
    expect(valid).toEqual({ valid: true, message: '', length: 2 })
  })

  it('可选辅助文本允许为空', () => {
    expect(validateImageQuery('', false)).toEqual({ valid: true, message: '', length: 0 })
    expect(validateImageQuery('   ', false)).toEqual({ valid: true, message: '', length: 0 })
  })

  it('长度上限按 Unicode 码点计算（emoji 代理对按 1 个字符计）', () => {
    const atLimit = '😀'.repeat(IMAGE_QUERY_MAX_LENGTH)
    // UTF-16 长度为上限的两倍，仍应通过
    expect(atLimit.length).toBe(IMAGE_QUERY_MAX_LENGTH * 2)
    expect(validateImageQuery(atLimit)).toEqual({
      valid: true,
      message: '',
      length: IMAGE_QUERY_MAX_LENGTH,
    })

    const overLimit = '😀'.repeat(IMAGE_QUERY_MAX_LENGTH + 1)
    const result = validateImageQuery(overLimit)
    expect(result.valid).toBe(false)
    expect(result.length).toBe(IMAGE_QUERY_MAX_LENGTH + 1)
    expect(result.message).toContain(String(IMAGE_QUERY_MAX_LENGTH))
    expect(result.message).toContain(String(IMAGE_QUERY_MAX_LENGTH + 1))
  })
})

describe('validateImageUrl', () => {
  it('接受 http/https 链接并去除首尾空白', () => {
    expect(validateImageUrl(' https://example.com/cat.jpg?size=large ')).toEqual({ valid: true, message: '' })
    expect(validateImageUrl('http://example.com/cat.png')).toEqual({ valid: true, message: '' })
    expect(validateImageUrl('https://example.com:8443/a/b.webp')).toEqual({ valid: true, message: '' })
  })

  it('拒绝空值、格式错误与非 http(s) 协议', () => {
    expect(validateImageUrl('   ').message).toContain('请输入')
    expect(validateImageUrl('not a url').valid).toBe(false)
    expect(validateImageUrl('ftp://example.com/cat.jpg').valid).toBe(false)
    expect(validateImageUrl('javascript:alert(1)').valid).toBe(false)
    expect(validateImageUrl('data:image/png;base64,aGVsbG8=').valid).toBe(false)
    expect(validateImageUrl('http://?x=1').valid).toBe(false)
    expect(validateImageUrl('http://').valid).toBe(false)
  })

  it('拒绝包含用户名或密码的链接', () => {
    expect(validateImageUrl('https://user:pass@example.com/cat.jpg').message).toContain('用户名')
    expect(validateImageUrl('https://user@example.com/cat.jpg').valid).toBe(false)
    expect(validateImageUrl('https://:pass@example.com/cat.jpg').valid).toBe(false)
    expect(validateImageUrl('https://example.com/@cat.jpg')).toEqual({ valid: true, message: '' })
  })

  it('长度上限为 8192 个字符（去除首尾空白后）', () => {
    const prefix = 'https://example.com/'
    const atLimit = prefix + 'a'.repeat(IMAGE_URL_MAX_LENGTH - prefix.length)
    expect(atLimit.length).toBe(IMAGE_URL_MAX_LENGTH)
    expect(validateImageUrl(atLimit)).toEqual({ valid: true, message: '' })
    expect(validateImageUrl(`${atLimit}a`).valid).toBe(false)
    expect(validateImageUrl(`  ${atLimit}  `)).toEqual({ valid: true, message: '' })
  })
})

describe('validateImageFile', () => {
  const base = { type: 'image/png', name: 'cat.png', size: 1024 }

  it('接受白名单内的 MIME 与大小边界', () => {
    for (const type of IMAGE_ACCEPTED_MIME) {
      expect(validateImageFile({ ...base, type }).valid).toBe(true)
    }
    expect(validateImageFile({ ...base, size: 1 }).valid).toBe(true)
    expect(validateImageFile({ ...base, size: IMAGE_FILE_MAX_BYTES }).valid).toBe(true)
    expect(IMAGE_ACCEPT_ATTR.split(',')).toEqual([...IMAGE_ACCEPTED_MIME])
  })

  it('拒绝空文件与超过 32 MiB 的文件', () => {
    expect(validateImageFile({ ...base, size: 0 }).valid).toBe(false)
    expect(validateImageFile({ ...base, size: 0 }).message).toContain('为空')
    const tooBig = validateImageFile({ ...base, size: IMAGE_FILE_MAX_BYTES + 1 })
    expect(tooBig.valid).toBe(false)
    expect(tooBig.message).toContain('32')
    expect(validateImageFile({ ...base, size: -1 }).valid).toBe(false)
    expect(validateImageFile({ ...base, size: Number.NaN }).valid).toBe(false)
  })

  it('type 为空时按扩展名兜底（大小写不敏感）', () => {
    for (const name of ['a.jpg', 'a.JPEG', 'a.PNG', 'a.gif', 'a.WebP']) {
      expect(validateImageFile({ ...base, type: '', name }).valid).toBe(true)
    }
    expect(validateImageFile({ ...base, type: '', name: 'a.bmp' }).valid).toBe(false)
    expect(validateImageFile({ ...base, type: '', name: 'no-extension' }).valid).toBe(false)
    expect(validateImageFile({ ...base, type: '', name: '' }).valid).toBe(false)
  })

  it('拒绝非白名单 MIME，即使扩展名是图片', () => {
    expect(validateImageFile({ ...base, type: 'image/svg+xml', name: 'a.svg' }).valid).toBe(false)
    expect(validateImageFile({ ...base, type: 'application/octet-stream' }).valid).toBe(false)
    expect(validateImageFile({ ...base, type: 'image/bmp' }).valid).toBe(false)
    expect(validateImageFile({ ...base, type: 'image/svg+xml', name: 'a.png' }).message).toContain('JPEG')
  })
})

describe('validateImageRegion', () => {
  it('接受全图与 0–1 范围内的有效子区域', () => {
    expect(validateImageRegion(undefined).valid).toBe(true)
    expect(validateImageRegion(null).valid).toBe(true)
    expect(validateImageRegion({ x_min: 0, y_min: 0, x_max: 1, y_max: 1 }).valid).toBe(true)
    expect(validateImageRegion({ x_min: 0.1, y_min: 0.2, x_max: 0.3, y_max: 0.4 }).valid).toBe(true)
  })

  it('拒绝越界、非有限数与无效范围', () => {
    expect(validateImageRegion({ x_min: -0.1, y_min: 0, x_max: 1, y_max: 1 }).valid).toBe(false)
    expect(validateImageRegion({ x_min: 0, y_min: 0, x_max: 1.1, y_max: 1 }).valid).toBe(false)
    expect(validateImageRegion({ x_min: 0, y_min: 0, x_max: Number.NaN, y_max: 1 }).valid).toBe(false)
    expect(validateImageRegion({ x_min: 0, y_min: 0, x_max: Number.POSITIVE_INFINITY, y_max: 1 }).valid).toBe(false)
    expect(validateImageRegion({ x_min: 0.5, y_min: 0, x_max: 0.5, y_max: 1 }).valid).toBe(false)
    expect(validateImageRegion({ x_min: 0.6, y_min: 0, x_max: 0.5, y_max: 1 }).valid).toBe(false)
    expect(validateImageRegion({ x_min: 0, y_min: 0.8, x_max: 1, y_max: 0.2 }).valid).toBe(false)
    expect(validateImageRegion({ x_min: 0, y_min: 0.2, x_max: 1, y_max: 0.2 }).valid).toBe(false)
  })
})

describe('imageResultCandidates / URL helpers', () => {
  it('按 thumbnail_url → url → originurl 收集 http(s) 地址并去重', () => {
    const shared = 'https://img.example.com/shared.jpg'
    expect(
      imageResultCandidates({
        thumbnail_url: ' https://thumb.example.com/a.jpg ',
        url: 'http://img.example.com/a.jpg',
        originurl: 'https://origin.example.com/a.jpg',
      }),
    ).toEqual(['https://thumb.example.com/a.jpg', 'http://img.example.com/a.jpg', 'https://origin.example.com/a.jpg'])

    expect(
      imageResultCandidates({
        thumbnail_url: shared,
        url: shared,
        originurl: 'ftp://origin.example.com/a.jpg',
      }),
    ).toEqual([shared])
  })

  it('过滤空值、非法协议与相对地址', () => {
    expect(imageResultCandidates(null)).toEqual([])
    expect(imageResultCandidates({})).toEqual([])
    expect(
      imageResultCandidates({
        thumbnail_url: '',
        url: '/relative/a.jpg',
        originurl: 'https://origin.example.com/a.jpg',
      }),
    ).toEqual(['https://origin.example.com/a.jpg'])
    expect(
      imageResultCandidates({
        thumbnail_url: 'data:image/png;base64,aGVsbG8=',
        url: 'javascript:alert(1)',
        originurl: ' https://origin.example.com/a.jpg ',
      }),
    ).toEqual(['https://origin.example.com/a.jpg'])
  })

  it('isHttpUrl 与 isHttpsUrl 区分协议', () => {
    expect(isHttpUrl('http://example.com/a.jpg')).toBe(true)
    expect(isHttpUrl('https://example.com/a.jpg')).toBe(true)
    expect(isHttpUrl('ftp://example.com/a.jpg')).toBe(false)
    expect(isHttpUrl('/a.jpg')).toBe(false)
    expect(isHttpUrl(null)).toBe(false)
    expect(isHttpsUrl('https://example.com/a.jpg')).toBe(true)
    expect(isHttpsUrl('http://example.com/a.jpg')).toBe(false)
  })
})

describe('readImageFileAsDataUrl', () => {
  it('读取为 data URL，并返回不带前缀的 base64', async () => {
    const file = new File(['hello'], 'cat.png', { type: 'image/png' })
    const result = await readImageFileAsDataUrl(file)
    const expected = btoa('hello')
    expect(result.dataUrl).toBe(`data:image/png;base64,${expected}`)
    expect(result.base64).toBe(expected)
    expect(result.base64.startsWith('data:')).toBe(false)
    expect(result.fileName).toBe('cat.png')
    expect(result.size).toBe(5)
  })

  it('stripBase64DataUrl 去掉前缀并保留纯 Base64', () => {
    expect(stripBase64DataUrl('data:image/jpeg;base64,QUFB')).toBe('QUFB')
    expect(stripBase64DataUrl('data:image/png;charset=utf-8;base64,QUFB')).toBe('QUFB')
    expect(stripBase64DataUrl('  QUFB  ')).toBe('QUFB')
  })

  it('读取失败时抛出带中文消息的 Error', async () => {
    class FailingFileReader {
      result: string | null = null
      onerror: (() => void) | null = null
      onabort: (() => void) | null = null
      onload: (() => void) | null = null
      readAsDataURL(): void {
        throw new Error('boom')
      }
    }
    vi.stubGlobal('FileReader', FailingFileReader)
    const file = new File(['hello'], 'broken.png', { type: 'image/png' })
    await expect(readImageFileAsDataUrl(file)).rejects.toThrow('读取图片失败')
  })

  it('FileReader 触发 error 时拒绝', async () => {
    class ErrorEventFileReader {
      result: string | null = null
      onerror: (() => void) | null = null
      onabort: (() => void) | null = null
      onload: (() => void) | null = null
      readAsDataURL(): void {
        this.onerror?.()
      }
    }
    vi.stubGlobal('FileReader', ErrorEventFileReader)
    const file = new File(['hello'], 'broken.png', { type: 'image/png' })
    await expect(readImageFileAsDataUrl(file)).rejects.toThrow('读取图片失败，请重新选择文件')
  })
})

describe('图像搜索历史', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('使用独立的存储键，初始为空', () => {
    expect(STORAGE_KEYS.imageHistory).toBe('deepsearch.image-history.v1')
    expect(readImageSearchHistory()).toEqual([])
  })

  it('提交后保存并按最近使用排序、去重', () => {
    addImageSearchHistory(' 橘猫 ')
    addImageSearchHistory('黑白照片')
    addImageSearchHistory('橘猫')

    expect(readImageSearchHistory()).toEqual(['橘猫', '黑白照片'])
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.imageHistory) ?? 'null')).toEqual([
      '橘猫',
      '黑白照片',
    ])
  })

  it('忽略空值与超长查询，并截断到上限', () => {
    expect(addImageSearchHistory('   ')).toEqual([])
    expect(addImageSearchHistory('x'.repeat(IMAGE_QUERY_MAX_LENGTH + 1))).toEqual([])

    for (let index = 0; index < MAX_IMAGE_SEARCH_HISTORY + 3; index += 1) {
      addImageSearchHistory(`图像 ${index}`)
    }

    const history = readImageSearchHistory()
    expect(history).toHaveLength(MAX_IMAGE_SEARCH_HISTORY)
    expect(history[0]).toBe(`图像 ${MAX_IMAGE_SEARCH_HISTORY + 2}`)
  })

  it('读取时过滤非法项、重复项与超长项', () => {
    localStorage.setItem(
      STORAGE_KEYS.imageHistory,
      JSON.stringify(['合法', 42, '', '合法', ' 另一条  ', null, 'x'.repeat(IMAGE_QUERY_MAX_LENGTH + 1)]),
    )

    expect(readImageSearchHistory()).toEqual(['合法', '另一条'])
  })

  it('按 Unicode 码点接受恰好 10000 个字符的查询', () => {
    const query = '😀'.repeat(IMAGE_QUERY_MAX_LENGTH)
    addImageSearchHistory(query)
    expect(readImageSearchHistory()).toEqual([query])
  })

  it('可以清空图像搜索历史', () => {
    addImageSearchHistory('橘猫')
    clearImageSearchHistory()

    expect(readImageSearchHistory()).toEqual([])
    expect(localStorage.getItem(STORAGE_KEYS.imageHistory)).toBeNull()
  })
})
