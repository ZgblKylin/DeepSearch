import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import INDEX_HTML from '../../index.html?raw'

/**
 * index.html 内联首屏脚本的路由守卫：
 * - 带 image 参数（含 ?q=…&image=… 混合参数）时不做网页搜索预取，也不预加载结果页 chunk；
 * - 纯网页搜索路由（含只有 imageUrl、没有 image 的情况）保持原有预取与预加载。
 */

interface PrefetchRecord {
  query: string
  count: number
  oriQuestion: string
  apiKey: string
  promise: Promise<unknown>
  abort: () => void
}

type PrefetchHost = Window & { __DS_SEARCH_PREFETCH__?: PrefetchRecord }
const host = window as PrefetchHost

function inlineScript(marker: string): string {
  // 用 HTML 解析器读取脚本，避免手写标签正则的解析差异。
  const doc = new DOMParser().parseFromString(INDEX_HTML, 'text/html')
  const scripts = Array.from(doc.scripts, (script) => script.textContent ?? '')
  const matches = scripts.filter((source) => source.includes(marker))
  if (matches.length !== 1) throw new Error(`未找到唯一的内联脚本：${marker}`)
  return matches[0]!
}

const PREFETCH_SCRIPT = inlineScript('__DS_SEARCH_PREFETCH__')
const PRELOAD_SCRIPT = inlineScript('__DS_RESULTS_CHUNK__').replace(
  '__DS_RESULTS_CHUNK__',
  './assets/ResultsView-test.js',
)

function visit(url: string): void {
  window.history.replaceState(null, '', url)
}

function runPrefetch(): void {
  new Function(PREFETCH_SCRIPT)()
}

function runPreload(): void {
  new Function(PRELOAD_SCRIPT)()
}

function preloadLinks(): HTMLLinkElement[] {
  return Array.from(document.head.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]'))
}

function stubFetch() {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    text: () => Promise.resolve(JSON.stringify({ results: [] })),
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function storeSettings(): void {
  window.localStorage.setItem(
    'deepsearch.settings.v1',
    JSON.stringify({ apiKey: 'sk-index-test', resultCount: 10 }),
  )
}

beforeEach(() => {
  window.history.replaceState(null, '', '/')
  window.localStorage.clear()
  delete host.__DS_SEARCH_PREFETCH__
  for (const link of preloadLinks()) link.remove()
})

afterEach(() => {
  host.__DS_SEARCH_PREFETCH__?.abort()
  delete host.__DS_SEARCH_PREFETCH__
  for (const link of preloadLinks()) link.remove()
  vi.unstubAllGlobals()
})

describe('index.html 搜索预取：图像页优先', () => {
  it.each([
    '/?q=cat&image=cat',
    '/?q=cat&image=',
    '/?q=cat&image',
    '/?q=cat&image=dog&imageUrl=https%3A%2F%2Fexample.com%2Fa.jpg',
  ])('带 image 参数时跳过网页预取：%s', (url) => {
    storeSettings()
    const fetchMock = stubFetch()
    visit(url)

    runPrefetch()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(host.__DS_SEARCH_PREFETCH__).toBeUndefined()
  })

  it.each([
    '/?q=cat',
    '/?q=cat&imageUrl=https%3A%2F%2Fexample.com%2Fa.jpg',
  ])('没有 image 参数时保持原有预取：%s', async (url) => {
    storeSettings()
    const fetchMock = stubFetch()
    visit(url)

    runPrefetch()

    const record = host.__DS_SEARCH_PREFETCH__
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(record).toMatchObject({
      query: 'cat',
      count: 10,
      oriQuestion: 'cat',
      apiKey: 'sk-index-test',
    })
    const [target, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(target).toBe('https://api.deepseek.com/v1/tools/search')
    expect(JSON.parse(String(init.body))).toEqual({
      query: 'cat',
      count: 10,
      need_content: false,
      ori_question: 'cat',
    })
    await expect(record?.promise).resolves.toEqual({ results: [] })
  })
})

describe('index.html 结果页 chunk 预加载：仅网页搜索路由', () => {
  it.each([
    '/?q=cat&image=cat',
    '/?q=cat&image=',
    '/?q=cat&image',
    '/?image=cat',
    '/?image=cat&q=cat',
    '/?image=&q=cat',
  ])('图像路由或混合参数不预加载 ResultsView：%s', (url) => {
    visit(url)

    runPreload()

    expect(preloadLinks()).toHaveLength(0)
  })

  it.each([
    '/?q=cat',
    '/?q=cat&imageUrl=https%3A%2F%2Fexample.com%2Fa.jpg',
  ])('网页搜索路由预加载 ResultsView：%s', (url) => {
    visit(url)

    runPreload()

    const links = preloadLinks()
    expect(links).toHaveLength(1)
    expect(links[0]?.getAttribute('rel')).toBe('modulepreload')
    expect(links[0]?.getAttribute('href')).toBe('./assets/ResultsView-test.js')
  })

  it('没有 q 时保持不预加载', () => {
    visit('/')
    runPreload()
    expect(preloadLinks()).toHaveLength(0)
  })
})
