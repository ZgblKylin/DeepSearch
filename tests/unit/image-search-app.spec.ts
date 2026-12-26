import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import App from '@/App.vue'
import { useAi } from '@/composables/useAi'
import { useImageSearch } from '@/composables/useImageSearch'
import { useImageVisualSearch } from '@/composables/useImageVisualSearch'
import { useQueryRoute } from '@/composables/useQueryRoute'
import { useSearch } from '@/composables/useSearch'
import { useSettings } from '@/stores/settings'
import { useUi } from '@/stores/ui'
import { useUsage } from '@/stores/usage'
import type { ChatResult, ChatUsage, ImageSearchResult, SearchResult } from '@/types'

/**
 * App 集成：图像路由编排与无 AI 门控。
 * - 直接打开 ?image=cat / ?image=...&imageUrl=... 只调用 searchImages；
 * - 同时存在 q 与 image 时以图像页为准，绝不调用 searchWeb / chatCompletion；
 * - 首页顶栏入口 → 图像首页 → hero 提交 → 结果 + 顶栏紧凑搜索框；
 * - 点模式入口回首页、popstate 切到网页结果后，网页搜索与 AI 摘要恢复。
 * 仅 mock api 的请求函数；normalize 等纯函数、路由、store 与组件均为真实实现。
 */
const { searchWebMock, searchImagesMock, chatCompletionMock } = vi.hoisted(() => ({
  searchWebMock: vi.fn(),
  searchImagesMock: vi.fn(),
  chatCompletionMock: vi.fn(),
}))

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>()
  return {
    ...actual,
    searchWeb: searchWebMock,
    searchImages: searchImagesMock,
    chatCompletion: chatCompletionMock,
  }
})

const settingsStore = useSettings()
const uiStore = useUi()
const usageStore = useUsage()
const search = useSearch()
const ai = useAi()
const imageSearch = useImageSearch()
const route = useQueryRoute()
const visual = useImageVisualSearch()

const wrappers: VueWrapper[] = []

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
    authority: null,
    ...overrides,
  }
}

function makeSearchResult(overrides: Partial<SearchResult> = {}): SearchResult {
  return {
    rerank_score: 1.2,
    title: '网页结果',
    url: 'https://web.example.com/page',
    snippet: '网页摘要',
    summary: '',
    content: '',
    site_name: '网页站点',
    site_icon: '',
    date: '2026-12-20',
    author: '',
    authority: null,
    ...overrides,
  }
}

function chatUsage(): ChatUsage {
  return {
    promptCacheHitTokens: 0,
    promptCacheMissTokens: 120,
    completionTokens: 24,
    reasoningTokens: 0,
    totalTokens: 144,
  }
}

const CHAT_RESULT: ChatResult = {
  content: '这是 AI 摘要',
  reasoningContent: '',
  usage: chatUsage(),
  model: 'deepseek-flash',
  finishReason: 'stop',
}

function resetState(): void {
  settingsStore.resetAll()
  usageStore.resetUsage()
  uiStore.closeApiKeyModal()
  uiStore.closeErrorModal()
  uiStore.closeSettings()
  uiStore.dismissToast()
  search.cancel()
  void search.run('')
  ai.reset()
  imageSearch.reset()
  visual.closeDialog()
  window.localStorage.clear()
  window.history.replaceState(null, '', '/')
  route.syncFromLocation()
  imageSearch.reset()
}

function openAt(searchString: string): void {
  window.history.replaceState(null, '', `/${searchString}`)
  route.syncFromLocation()
  imageSearch.reset()
}

function mountApp(): VueWrapper {
  const wrapper = mount(App, {
    global: { stubs: { teleport: true } },
    attachTo: document.body,
  })
  wrappers.push(wrapper)
  return wrapper
}

function dispatchPopstate(): void {
  window.dispatchEvent(new PopStateEvent('popstate'))
}

function buttonByText(wrapper: VueWrapper, text: string): HTMLButtonElement {
  const found = wrapper
    .findAll('button')
    .find((button) => (button.text() ?? '').replace(/\s+/g, ' ').trim() === text)
  if (!found) throw new Error(`未找到按钮：${text}`)
  return found.element as HTMLButtonElement
}

beforeEach(() => {
  resetState()
  searchWebMock.mockReset()
  searchImagesMock.mockReset()
  chatCompletionMock.mockReset()
  searchWebMock.mockResolvedValue([])
  searchImagesMock.mockResolvedValue([])
  chatCompletionMock.mockResolvedValue(CHAT_RESULT)
  settingsStore.update({ apiKey: 'sk-app-test', aiMode: true })
})

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()!.unmount()
  document.body.innerHTML = ''
  visual.closeDialog()
  imageSearch.reset()
})

describe('App：直达图像路由', () => {
  it('?image=cat 直接发起 text_to_image，不调用网页搜索或 Chat，页面无 AI 控件', async () => {
    openAt('?image=cat')
    searchImagesMock.mockResolvedValue([
      makeImageResult(),
      makeImageResult({ title: '第二张', url: 'https://example.com/two' }),
    ])
    const wrapper = mountApp()

    await vi.waitFor(
      () => {
        expect(wrapper.findAll('.image-card')).toHaveLength(2)
      },
      { timeout: 4000 },
    )

    expect(searchImagesMock).toHaveBeenCalledTimes(1)
    const [apiKey, request] = searchImagesMock.mock.calls[0] as [string, Record<string, unknown>]
    expect(apiKey).toBe('sk-app-test')
    expect(request).toMatchObject({
      type: 'text_to_image',
      query: 'cat',
      count: settingsStore.settings.resultCount,
    })
    expect(request).not.toHaveProperty('image')
    expect(searchWebMock).not.toHaveBeenCalled()
    expect(chatCompletionMock).not.toHaveBeenCalled()

    expect(wrapper.find('.image-results-header').text()).toContain('找到 2 张图片')
    expect(wrapper.find('.ai-mode-toggle').exists()).toBe(false)
    expect(wrapper.find('.ai-sidebar').exists()).toBe(false)
    expect(wrapper.find('.app-main').text()).not.toContain('AI')
    expect(wrapper.find('.app-main').text()).not.toContain('摘要')
    expect(window.location.search).toBe('?image=cat')
  })

  it('?image=同款&imageUrl=... 优先发起 image_to_image 的 URL 请求', async () => {
    const url = 'https://example.com/poster.png'
    openAt(`?image=${encodeURIComponent('同款')}&imageUrl=${encodeURIComponent(url)}`)
    searchImagesMock.mockResolvedValue([makeImageResult()])
    const wrapper = mountApp()

    await vi.waitFor(
      () => {
        expect(wrapper.findAll('.image-card')).toHaveLength(1)
      },
      { timeout: 4000 },
    )
    expect(searchImagesMock).toHaveBeenCalledTimes(1)
    expect(searchImagesMock.mock.calls[0]?.[1]).toMatchObject({
      type: 'image_to_image',
      query: '同款',
      image: { url },
    })
    expect(searchWebMock).not.toHaveBeenCalled()
    expect(chatCompletionMock).not.toHaveBeenCalled()
    expect(wrapper.find('.image-results-header').text()).toContain('以图搜图')
    expect(wrapper.find('.image-results-header__preview').attributes('src')).toBe(url)
  })

  it('同时存在 q 与 image 时以图像页为准，不触发 searchWeb 或 Chat', async () => {
    openAt('?image=cat&q=dog')
    searchImagesMock.mockResolvedValue([makeImageResult()])
    const wrapper = mountApp()

    await vi.waitFor(
      () => {
        expect(wrapper.findAll('.image-card')).toHaveLength(1)
      },
      { timeout: 4000 },
    )
    expect(searchImagesMock).toHaveBeenCalledTimes(1)
    expect(searchImagesMock.mock.calls[0]?.[1]).toMatchObject({
      type: 'text_to_image',
      query: 'cat',
    })
    expect(searchWebMock).not.toHaveBeenCalled()
    expect(chatCompletionMock).not.toHaveBeenCalled()
    await flushPromises()
    await nextTick()
    expect(chatCompletionMock).not.toHaveBeenCalled()
  })
})

describe('App：入口与模式切换', () => {
  it('首页顶栏入口进入图像首页并提交文搜图；有会话后顶栏显示紧凑图像搜索框且无 AI 调用', async () => {
    searchImagesMock.mockResolvedValue([makeImageResult()])
    const wrapper = mountApp()
    await vi.waitFor(
      () => {
        expect(wrapper.find('.home').exists()).toBe(true)
      },
      { timeout: 4000 },
    )

    expect(wrapper.find('.home .search-mode-tabs').exists()).toBe(true)
    const modeLink = wrapper.find('.topbar__mode')
    expect(modeLink.text()).toContain('图像搜索')
    expect(modeLink.attributes('href')).toBe('/?image=')
    expect(wrapper.find('.topbar__search').exists()).toBe(false)
    expect(searchImagesMock).not.toHaveBeenCalled()
    expect(searchWebMock).not.toHaveBeenCalled()

    await modeLink.trigger('click')
    await vi.waitFor(
      () => {
        expect(window.location.search).toBe('?image=')
      },
      { timeout: 2000 },
    )
    await vi.waitFor(
      () => {
        expect(wrapper.find('.image-home').exists()).toBe(true)
      },
      { timeout: 4000 },
    )
    expect(route.isImageMode.value).toBe(true)
    expect(route.imageQuery.value).toBe('')
    expect(wrapper.find('.topbar__mode').text()).toContain('网页搜索')
    expect(wrapper.find('.topbar__mode').attributes('href')).toBe('/')
    // 图像首页不显示顶栏搜索，也不发起任何请求
    expect(wrapper.find('.topbar__search').exists()).toBe(false)
    expect(wrapper.find('.topbar--with-search').exists()).toBe(false)
    expect(searchImagesMock).not.toHaveBeenCalled()

    const input = wrapper.find('.image-home input[type="search"]')
    await input.setValue('cat')
    await wrapper.find('.image-home form').trigger('submit')
    await vi.waitFor(
      () => {
        expect(searchImagesMock).toHaveBeenCalledTimes(1)
      },
      { timeout: 4000 },
    )
    expect(searchImagesMock.mock.calls[0]?.[1]).toMatchObject({
      type: 'text_to_image',
      query: 'cat',
    })
    await vi.waitFor(
      () => {
        expect(wrapper.findAll('.image-card')).toHaveLength(1)
      },
      { timeout: 4000 },
    )
    expect(window.location.search).toBe('?image=cat')
    expect(wrapper.find('.image-home').exists()).toBe(false)
    await vi.waitFor(
      () => {
        expect(wrapper.find('.topbar__search .image-search-bar').exists()).toBe(true)
      },
      { timeout: 4000 },
    )
    expect(wrapper.find('.topbar--with-search').exists()).toBe(true)
    expect(
      (wrapper.find('.topbar__search input[type="search"]').element as HTMLInputElement).value,
    ).toBe('cat')
    expect(wrapper.find('.ai-mode-toggle').exists()).toBe(false)
    expect(wrapper.find('.app-main').text()).not.toContain('AI')
    expect(searchWebMock).not.toHaveBeenCalled()
    expect(chatCompletionMock).not.toHaveBeenCalled()
  })

  it('图像结果页点击顶栏“网页搜索”回首页：URL、图像状态与可见性正确，AI 开关恢复可用', async () => {
    openAt('?image=cat')
    searchImagesMock.mockResolvedValue([makeImageResult()])
    const wrapper = mountApp()
    await vi.waitFor(
      () => {
        expect(wrapper.findAll('.image-card')).toHaveLength(1)
      },
      { timeout: 4000 },
    )

    const modeLink = wrapper.find('.topbar__mode')
    expect(modeLink.text()).toContain('网页搜索')
    expect(modeLink.attributes('href')).toBe('/')
    await modeLink.trigger('click')
    await nextTick()

    expect(route.isImageMode.value).toBe(false)
    expect(route.imageQuery.value).toBeNull()
    expect(window.location.search).toBe('')
    expect(imageSearch.hasSession.value).toBe(false)
    expect(imageSearch.results.value).toEqual([])
    expect(wrapper.find('.home').exists()).toBe(true)
    expect(wrapper.find('.image-view').exists()).toBe(false)
    expect(wrapper.find('.ai-mode-toggle').exists()).toBe(true)
    expect(wrapper.find('.topbar__mode').text()).toContain('图像搜索')
    expect(wrapper.find('.topbar__search').exists()).toBe(false)
    expect(searchWebMock).not.toHaveBeenCalled()
    expect(chatCompletionMock).not.toHaveBeenCalled()
  })

  it('图像结果页收到 popstate 切到 ?q=dog 后：网页搜索与 AI 摘要恢复，图像会话被重置', async () => {
    openAt('?image=cat')
    searchImagesMock.mockResolvedValue([makeImageResult()])
    searchWebMock.mockResolvedValue([makeSearchResult()])
    const wrapper = mountApp()
    await vi.waitFor(
      () => {
        expect(wrapper.findAll('.image-card')).toHaveLength(1)
      },
      { timeout: 4000 },
    )
    expect(chatCompletionMock).not.toHaveBeenCalled()

    window.history.replaceState(null, '', '/?q=dog')
    dispatchPopstate()
    await vi.waitFor(
      () => {
        expect(searchWebMock).toHaveBeenCalledTimes(1)
      },
      { timeout: 4000 },
    )
    expect(searchWebMock.mock.calls[0]?.[0]).toBe('sk-app-test')
    expect(searchWebMock.mock.calls[0]?.[1]).toMatchObject({ query: 'dog' })
    await vi.waitFor(
      () => {
        expect(chatCompletionMock).toHaveBeenCalledTimes(1)
      },
      { timeout: 4000 },
    )
    await flushPromises()
    await nextTick()

    expect(route.isImageMode.value).toBe(false)
    expect(route.query.value).toBe('dog')
    expect(window.location.search).toBe('?q=dog')
    expect(imageSearch.hasSession.value).toBe(false)
    expect(imageSearch.results.value).toEqual([])
    expect(searchImagesMock).toHaveBeenCalledTimes(1)
    expect(wrapper.find('.image-view').exists()).toBe(false)
    await vi.waitFor(
      () => {
        expect(wrapper.find('.results-view').exists()).toBe(true)
      },
      { timeout: 4000 },
    )
    expect(wrapper.find('.ai-mode-toggle').exists()).toBe(true)
    expect(wrapper.find('.app-main').text()).not.toContain('没有与「cat」匹配的图片')
  })

  it('从 ?image=DeepSeek 后退到 ?image= 显示图像首页，前进后重新发起文搜图', async () => {
    openAt('?image=DeepSeek')
    searchImagesMock.mockResolvedValue([
      makeImageResult(),
      makeImageResult({ title: '第二张', url: 'https://example.com/two' }),
    ])
    const wrapper = mountApp()
    await vi.waitFor(
      () => {
        expect(wrapper.findAll('.image-card')).toHaveLength(2)
      },
      { timeout: 4000 },
    )
    expect(searchImagesMock).toHaveBeenCalledTimes(1)
    expect(wrapper.find('.image-results-header').text()).toContain('文搜图')

    // 浏览器后退：不经过 ImageView 的提交逻辑，但落到空图像路由必须回到首页
    window.history.replaceState(null, '', '/?image=')
    dispatchPopstate()
    await nextTick()
    await flushPromises()

    expect(route.isImageMode.value).toBe(true)
    expect(route.imageQuery.value).toBe('')
    expect(route.imageUrl.value).toBe('')
    expect(window.location.search).toBe('?image=')
    expect(imageSearch.hasSession.value).toBe(false)
    expect(imageSearch.results.value).toEqual([])
    expect(imageSearch.source.value).toBeNull()
    expect(wrapper.find('.image-home').exists()).toBe(true)
    expect(wrapper.find('.image-results-header').exists()).toBe(false)
    expect(wrapper.findAll('.image-card')).toHaveLength(0)
    expect(wrapper.find('.topbar__search').exists()).toBe(false)
    expect(wrapper.find('.topbar__mode').text()).toContain('网页搜索')
    expect(searchImagesMock).toHaveBeenCalledTimes(1)

    // 浏览器前进：reset 已清掉 lastAttempt，非 force 的 watcher 调用会重新搜索
    window.history.replaceState(null, '', '/?image=DeepSeek')
    dispatchPopstate()
    await vi.waitFor(
      () => {
        expect(searchImagesMock).toHaveBeenCalledTimes(2)
      },
      { timeout: 4000 },
    )
    expect(searchImagesMock.mock.calls[1]?.[1]).toMatchObject({
      type: 'text_to_image',
      query: 'DeepSeek',
    })
    await vi.waitFor(
      () => {
        expect(wrapper.findAll('.image-card')).toHaveLength(2)
      },
      { timeout: 4000 },
    )
    expect(wrapper.find('.image-home').exists()).toBe(false)
    expect(wrapper.find('.image-results-header').text()).toContain('找到 2 张图片')
    expect(wrapper.find('.image-results-header').text()).toContain('文搜图')
    expect(window.location.search).toBe('?image=DeepSeek')
    expect(imageSearch.hasSession.value).toBe(true)
  })

  it('在 App 内完成一次文搜图后上传图片：回到 ?image= 不经过 popstate，结果与文件来源不被重置', async () => {
    openAt('?image=cat')
    searchImagesMock.mockResolvedValue([makeImageResult()])
    const wrapper = mountApp()
    await vi.waitFor(
      () => {
        expect(wrapper.findAll('.image-card')).toHaveLength(1)
      },
      { timeout: 4000 },
    )
    expect(searchImagesMock).toHaveBeenCalledTimes(1)
    expect(wrapper.find('.image-results-header').text()).toContain('文搜图')

    // 弹窗由 ImageView 统一渲染；通过同一个单例打开，等同于顶栏相机入口
    visual.openDialog()
    await nextTick()
    expect(wrapper.find('.modal__title').text()).toBe('以图搜图')

    const file = new File(['upload'], 'upload.png', { type: 'image/png' })
    const fileInput = wrapper.find('input[type="file"]')
    Object.defineProperty(fileInput.element, 'files', { value: [file], configurable: true })
    await fileInput.trigger('change')
    await vi.waitFor(
      () => {
        expect(wrapper.find('.file-preview__thumb').exists()).toBe(true)
      },
      { timeout: 4000 },
    )
    await wrapper.find('.modal input[type="text"]').setValue('上传同款')
    buttonByText(wrapper, '开始搜图').click()

    await vi.waitFor(
      () => {
        expect(searchImagesMock).toHaveBeenCalledTimes(2)
      },
      { timeout: 4000 },
    )
    expect(searchImagesMock.mock.calls[1]?.[1]).toMatchObject({
      type: 'image_to_image',
      query: '上传同款',
      image: { base64: btoa('upload') },
    })

    await vi.waitFor(
      () => {
        expect(imageSearch.loading.value).toBe(false)
        expect(imageSearch.results.value).toHaveLength(1)
        expect(wrapper.find('.image-results-header').text()).toContain('以图搜图')
      },
      { timeout: 4000 },
    )
    await flushPromises()
    await nextTick()

    // 上传提交会 navigateImage('')，但不经过 popstate：必须保有文件来源与结果
    expect(route.isImageMode.value).toBe(true)
    expect(route.imageQuery.value).toBe('')
    expect(route.imageUrl.value).toBe('')
    expect(window.location.search).toBe('?image=')
    expect(window.location.search).not.toContain('上传同款')
    expect(window.location.search).not.toContain('base64')
    expect(imageSearch.hasSession.value).toBe(true)
    expect(imageSearch.source.value?.kind).toBe('file')
    expect(imageSearch.query.value).toBe('上传同款')
    expect(wrapper.findAll('.image-card')).toHaveLength(1)
    expect(wrapper.find('.image-results-header').text()).toContain('找到 1 张图片')
    expect(wrapper.find('.image-home').exists()).toBe(false)
    expect(visual.open.value).toBe(false)
  })
})
