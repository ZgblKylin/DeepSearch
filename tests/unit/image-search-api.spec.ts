import { afterEach, describe, expect, it, vi } from 'vitest'

import { normalizeImageSearchPayload, searchImages } from '@/lib/api'
import type { ImageSearchRequest } from '@/lib/api'
import { ApiError, isAbortError } from '@/lib/errors'
import type { ImageSearchResult } from '@/types'

interface CapturedRequest {
  url: string
  init: RequestInit
  headers: Record<string, string>
  body: Record<string, unknown>
}

function jsonResponse(payload: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

function stubFetchResponse(payload: unknown, status = 200): void {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(payload, status)))
}

function lastRequest(): CapturedRequest {
  const calls = vi.mocked(globalThis.fetch).mock.calls
  const call = calls[calls.length - 1]
  if (!call) throw new Error('fetch 未被调用')
  const [url, init] = call as [string, RequestInit]
  return {
    url,
    init,
    headers: (init.headers ?? {}) as Record<string, string>,
    body: JSON.parse(String(init.body)) as Record<string, unknown>,
  }
}

function sampleResult(): Record<string, unknown> {
  return {
    image: {
      originurl: 'https://origin.example.com/cat.jpg',
      image_alt: '一只橘猫',
      url: 'https://img.example.com/cat.jpg',
      thumbnail_url: 'https://thumb.example.com/cat.jpg',
    },
    rerank_score: 0.87,
    title: '一只橘猫',
    url: 'https://example.com/cats',
    snippet: '示例摘要',
    summary: '示例总结',
    site_name: '示例站点',
    site_icon: 'https://example.com/favicon.ico',
    date: '2026-12-01',
    authority: 4,
    content: [],
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('searchImages 请求体契约', () => {
  it('text_to_image 只发送 type/query/count/need_content，并归一化返回结果', async () => {
    stubFetchResponse({ type: 'text_to_image', results: [sampleResult(), { title: '无来源', url: null }] })

    const results = await searchImages('  sk-test  ', {
      type: 'text_to_image',
      query: '  橘猫  ',
      count: 8,
    })

    const { url, init, headers, body } = lastRequest()
    expect(url).toBe('https://api.deepseek.com/v1/tools/search')
    expect(init.method).toBe('POST')
    expect(headers.Authorization).toBe('Bearer sk-test')
    expect(headers['Content-Type']).toBe('application/json')
    expect(headers.Accept).toBe('application/json')
    expect(init.body).toBe(JSON.stringify(body))
    expect(body).toEqual({
      type: 'text_to_image',
      query: '橘猫',
      count: 8,
      need_content: false,
    })
    expect(Object.keys(body).sort()).toEqual(['count', 'need_content', 'query', 'type'])
    expect(body).not.toHaveProperty('image')
    expect(body).not.toHaveProperty('localization')
    expect(body).not.toHaveProperty('ori_question')

    expect(results).toEqual<ImageSearchResult[]>([
      {
        image: {
          originurl: 'https://origin.example.com/cat.jpg',
          image_alt: '一只橘猫',
          url: 'https://img.example.com/cat.jpg',
          thumbnail_url: 'https://thumb.example.com/cat.jpg',
        },
        rerank_score: 0.87,
        title: '一只橘猫',
        url: 'https://example.com/cats',
        snippet: '示例摘要',
        summary: '示例总结',
        site_name: '示例站点',
        site_icon: 'https://example.com/favicon.ico',
        date: '2026-12-01',
        authority: 4,
      },
    ])
    expect('content' in results[0]!).toBe(false)
  })

  it('text_to_image 即使收到多余的 image 字段也不会发送', async () => {
    stubFetchResponse({ type: 'text_to_image', results: [] })
    const request = {
      type: 'text_to_image',
      query: '猫',
      count: 5,
      image: { url: 'https://example.com/cat.jpg' },
    } as unknown as ImageSearchRequest

    await searchImages('sk-test', request)

    const { body } = lastRequest()
    expect(body).toEqual({
      type: 'text_to_image',
      query: '猫',
      count: 5,
      need_content: false,
    })
    expect(body).not.toHaveProperty('image')
  })

  it('image_to_image（URL + query + region）只发送一个 image.url', async () => {
    stubFetchResponse({ type: 'image_to_image', results: [] })
    const region = { x_min: 0.1, y_min: 0.2, x_max: 0.9, y_max: 0.8 }

    await searchImages('sk-test', {
      type: 'image_to_image',
      query: '  更多相似图片  ',
      count: 12,
      image: { url: ' https://example.com/cat.jpg ', region },
    })

    const { body } = lastRequest()
    expect(body).toEqual({
      type: 'image_to_image',
      query: '更多相似图片',
      count: 12,
      need_content: false,
      image: { url: 'https://example.com/cat.jpg', region },
    })
    expect(Object.keys(body).sort()).toEqual(['count', 'image', 'need_content', 'query', 'type'])
    const image = body.image as Record<string, unknown>
    expect(Object.keys(image).sort()).toEqual(['region', 'url'])
    expect(image).not.toHaveProperty('base64')
    expect(body).not.toHaveProperty('localization')
    expect(body).not.toHaveProperty('ori_question')
  })

  it('image_to_image（base64）省略空 query 与 region，base64 不带 data URL 前缀', async () => {
    stubFetchResponse({ type: 'image_to_image', results: [] })

    await searchImages('sk-test', {
      type: 'image_to_image',
      query: '   ',
      count: 3,
      image: { base64: 'aGVsbG8=' },
    })

    const { body } = lastRequest()
    expect(body).toEqual({
      type: 'image_to_image',
      count: 3,
      need_content: false,
      image: { base64: 'aGVsbG8=' },
    })
    expect(body).not.toHaveProperty('query')
    const image = body.image as Record<string, unknown>
    expect(image).not.toHaveProperty('region')
    expect(image).not.toHaveProperty('url')
  })

  it('image_to_image 若收到带前缀的 base64 会剥离为纯 Base64', async () => {
    stubFetchResponse({ type: 'image_to_image', results: [] })

    await searchImages('sk-test', {
      type: 'image_to_image',
      count: 3,
      image: { base64: 'data:image/png;base64,aGVsbG8=' },
    })

    const { body } = lastRequest()
    expect((body.image as Record<string, unknown>).base64).toBe('aGVsbG8=')
  })

  it('image_to_image 同时出现 url 与 base64 时只发送 url', async () => {
    stubFetchResponse({ type: 'image_to_image', results: [] })
    const request = {
      type: 'image_to_image',
      count: 3,
      image: { url: 'https://example.com/cat.jpg', base64: 'QUFB' },
    } as unknown as ImageSearchRequest

    await searchImages('sk-test', request)

    const image = lastRequest().body.image as Record<string, unknown>
    expect(image).toEqual({ url: 'https://example.com/cat.jpg' })
    expect(image).not.toHaveProperty('base64')
  })
})

describe('normalizeImageSearchPayload', () => {
  it('归一化缺失、null 与非法类型，并丢弃无来源页 url 的条目', () => {
    const results = normalizeImageSearchPayload({
      type: 'text_to_image',
      results: [
        {
          image: { originurl: null, image_alt: 123, url: '', thumbnail_url: undefined },
          rerank_score: null,
          title: null,
          url: ' https://example.com/a ',
          snippet: null,
          summary: 7,
          site_name: null,
          site_icon: null,
          date: null,
          authority: '4',
          content: ['忽略'],
        },
        {
          image: {
            originurl: ' https://origin.example.com/b.jpg ',
            image_alt: 'B',
            url: 'http://img.example.com/b.jpg',
            thumbnail_url: ' https://thumb.example.com/b.jpg ',
          },
          rerank_score: 'bad',
          title: ' 标题 ',
          url: 'https://example.com/b',
          snippet: 's',
          summary: 'sum',
          site_name: '站点',
          site_icon: ' https://example.com/favicon.ico ',
          date: '2026-12-01',
          authority: 3.5,
        },
        { image: {}, title: '缺少来源页', url: null },
        { title: '空来源页', url: '   ' },
        { image: null, title: 'image 非对象', url: 'https://example.com/c' },
        null,
        'string',
        42,
        [],
      ],
    })

    expect(results).toHaveLength(3)
    expect(results[0]).toEqual({
      image: { originurl: '', image_alt: '', url: '', thumbnail_url: '' },
      rerank_score: 0,
      title: 'https://example.com/a',
      url: 'https://example.com/a',
      snippet: '',
      summary: '',
      site_name: '',
      site_icon: '',
      date: '',
      authority: null,
    })
    expect(results[1]).toEqual({
      image: {
        originurl: 'https://origin.example.com/b.jpg',
        image_alt: 'B',
        url: 'http://img.example.com/b.jpg',
        thumbnail_url: 'https://thumb.example.com/b.jpg',
      },
      rerank_score: 0,
      title: '标题',
      url: 'https://example.com/b',
      snippet: 's',
      summary: 'sum',
      site_name: '站点',
      site_icon: 'https://example.com/favicon.ico',
      date: '2026-12-01',
      authority: 3.5,
    })
    expect(results[2]?.image).toEqual({ originurl: '', image_alt: '', url: '', thumbnail_url: '' })
  })

  it('authority 为非有限数时归一化为 null', () => {
    const results = normalizeImageSearchPayload({
      results: [
        { url: 'https://example.com/a', authority: Number.NaN },
        { url: 'https://example.com/b', authority: Number.POSITIVE_INFINITY },
        { url: 'https://example.com/c', authority: 0 },
        { url: 'https://example.com/d' },
      ],
    })

    expect(results.map((item) => item.authority)).toEqual([null, null, 0, null])
  })

  it('空结果数组返回空数组', () => {
    expect(normalizeImageSearchPayload({ results: [] })).toEqual([])
  })

  it('results 非数组或载荷非法时抛出 invalid_response（context image）', () => {
    const invalidPayloads: unknown[] = [
      null,
      undefined,
      'text',
      [],
      {},
      { results: null },
      { results: {} },
      { results: 'x' },
      { results: 0 },
    ]
    for (const payload of invalidPayloads) {
      let caught: unknown
      try {
        normalizeImageSearchPayload(payload)
      } catch (error) {
        caught = error
      }
      expect(caught).toBeInstanceOf(ApiError)
      expect(caught).toMatchObject({
        code: 'invalid_response',
        status: null,
        context: 'image',
      })
      expect((caught as ApiError).message).toContain('results')
    }
  })
})

describe('searchImages 错误与取消', () => {
  it('缺少 API Key 时不请求并抛出 missing_api_key', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await expect(searchImages('   ', { type: 'text_to_image', query: '猫', count: 5 })).rejects.toMatchObject({
      name: 'ApiError',
      code: 'missing_api_key',
      context: 'image',
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('非 2xx JSON 错误归一化为 ApiError 并保留 context/status/requestId', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(
          { error: { code: 'invalid_api_key', type: 'invalid_request_error', message: 'Key 无效' } },
          401,
          { 'x-request-id': 'req-123' },
        ),
      ),
    )

    const error = await searchImages('sk-test', {
      type: 'text_to_image',
      query: '猫',
      count: 5,
    }).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'invalid_api_key',
      type: 'invalid_request_error',
      message: 'Key 无效',
      requestId: 'req-123',
      context: 'image',
    })
  })

  it('200 但 results 非数组时抛出 invalid_response（context image）', async () => {
    stubFetchResponse({ type: 'text_to_image', results: null })

    await expect(
      searchImages('sk-test', { type: 'text_to_image', query: '猫', count: 5 }),
    ).rejects.toMatchObject({
      name: 'ApiError',
      code: 'invalid_response',
      context: 'image',
    })
  })

  it('200 但响应不是合法 JSON 时抛出 invalid_response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('not-json', { status: 200 })))

    await expect(
      searchImages('sk-test', { type: 'text_to_image', query: '猫', count: 5 }),
    ).rejects.toMatchObject({
      name: 'ApiError',
      code: 'invalid_response',
      context: 'image',
    })
  })

  it('网络异常归一化为 network_error（context image）', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')))

    await expect(
      searchImages('sk-test', { type: 'text_to_image', query: '猫', count: 5 }),
    ).rejects.toMatchObject({
      name: 'ApiError',
      code: 'network_error',
      status: null,
      context: 'image',
    })
  })

  it('调用方中止请求时保留原生 AbortError，不归一化为 timeout', async () => {
    const controller = new AbortController()
    vi.stubGlobal('fetch', vi.fn().mockImplementation((_url: string, init: RequestInit) => {
      return new Promise((_resolve, reject) => {
        const fail = () => reject(new DOMException('The operation was aborted.', 'AbortError'))
        const signal = init.signal as AbortSignal
        if (signal.aborted) fail()
        else signal.addEventListener('abort', fail, { once: true })
      })
    }))

    const pending = searchImages('sk-test', {
      type: 'text_to_image',
      query: '猫',
      count: 5,
      signal: controller.signal,
    })
    controller.abort()

    const caught = await pending.catch((error: unknown) => error)
    expect(isAbortError(caught)).toBe(true)
    expect(caught).not.toBeInstanceOf(ApiError)
  })

  it('signal 已中止时同样保留 AbortError', async () => {
    const controller = new AbortController()
    controller.abort()
    vi.stubGlobal('fetch', vi.fn().mockImplementation((_url: string, init: RequestInit) => {
      return Promise.reject(new DOMException('The operation was aborted.', 'AbortError'))
    }))

    const caught = await searchImages('sk-test', {
      type: 'text_to_image',
      query: '猫',
      count: 5,
      signal: controller.signal,
    }).catch((error: unknown) => error)

    expect(isAbortError(caught)).toBe(true)
    const call = vi.mocked(globalThis.fetch).mock.calls[0]
    expect((call?.[1] as RequestInit | undefined)?.signal?.aborted).toBe(true)
  })

  it('超过 30 秒归一化为 timeout（context image）', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', vi.fn().mockImplementation((_url: string, init: RequestInit) => {
      return new Promise((_resolve, reject) => {
        const fail = () => reject(new DOMException('The operation was aborted.', 'AbortError'))
        const signal = init.signal as AbortSignal
        if (signal.aborted) fail()
        else signal.addEventListener('abort', fail, { once: true })
      })
    }))

    const pending = searchImages('sk-test', { type: 'text_to_image', query: '猫', count: 5 })
    let settled = false
    pending.then(
      () => { settled = true },
      () => { settled = true },
    )
    const assertion = expect(pending).rejects.toMatchObject({
      name: 'ApiError',
      code: 'timeout',
      status: null,
      context: 'image',
    })

    await vi.advanceTimersByTimeAsync(29_999)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await assertion
  })
})
