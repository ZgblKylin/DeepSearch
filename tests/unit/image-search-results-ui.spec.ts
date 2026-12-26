import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import ImageEmptyState from '@/components/image/ImageEmptyState.vue'
import ImageLightbox from '@/components/image/ImageLightbox.vue'
import ImageResultCard from '@/components/image/ImageResultCard.vue'
import ImageResultsGrid from '@/components/image/ImageResultsGrid.vue'
import ImageResultsHeader from '@/components/image/ImageResultsHeader.vue'
import ImageResultsSkeleton from '@/components/image/ImageResultsSkeleton.vue'
import ImageToImageDialog from '@/components/image/ImageToImageDialog.vue'
import { useImageSearch } from '@/composables/useImageSearch'
import { useImageVisualSearch } from '@/composables/useImageVisualSearch'
import { useQueryRoute } from '@/composables/useQueryRoute'
import { searchImages } from '@/lib/api'
import { readImageSearchHistory } from '@/lib/imageSearchHistory'
import { useSettings } from '@/stores/settings'
import { useUi } from '@/stores/ui'
import { useUsage } from '@/stores/usage'
import type { ImageSearchResult } from '@/types'
import ImageView from '@/views/ImageView.vue'

/**
 * 图像搜索结果 UI：
 * - 卡片候选回退、网格与灯箱（导航、键盘、替换越界关闭）；
 * - 状态条与空态/骨架；
 * - ImageView 首页与结果区、Key 配置、重试、错误/空态、弹窗提交编排。
 * searchImages 被 mock；其余校验、状态单例与路由使用真实实现。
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
const route = useQueryRoute()
const visual = useImageVisualSearch()

const wrappers: VueWrapper[] = []

function track(wrapper: VueWrapper): VueWrapper {
  wrappers.push(wrapper)
  return wrapper
}

function untrack(wrapper: VueWrapper): void {
  const index = wrappers.indexOf(wrapper)
  if (index >= 0) wrappers.splice(index, 1)
}

function makeImageResult(
  overrides: Partial<ImageSearchResult> = {},
  image: Partial<ImageSearchResult['image']> = {},
): ImageSearchResult {
  return {
    image: {
      originurl: 'https://origin.example.com/cat-origin.jpg',
      image_alt: '一只橘猫躺在窗台上',
      url: 'https://img.example.com/cat.jpg',
      thumbnail_url: 'https://thumb.example.com/cat.jpg',
      ...image,
    },
    rerank_score: 0.9,
    title: '窗台上的橘猫',
    url: 'https://example.com/posts/cat',
    snippet: '一只橘猫在窗台上晒太阳',
    summary: '',
    site_name: '示例站点',
    site_icon: '',
    date: '2026-12-01',
    authority: null,
    ...overrides,
  }
}

function mountWithTeleport(component: Parameters<typeof mount>[0], options: Record<string, unknown> = {}): VueWrapper {
  return track(
    mount(component, {
      global: { stubs: { teleport: true } },
      attachTo: document.body,
      ...options,
    }),
  )
}

function buttonByText(wrapper: VueWrapper, text: string): HTMLButtonElement {
  const found = wrapper
    .findAll('button')
    .find((button) => (button.text() ?? '').replace(/\s+/g, ' ').trim() === text)
  if (!found) throw new Error(`未找到按钮：${text}`)
  return found.element as HTMLButtonElement
}

function setLocation(search: string): void {
  window.history.replaceState(null, '', `/${search}`)
  route.syncFromLocation()
  imageSearch.reset()
  visual.closeDialog()
}

/** 通过以图搜图弹窗完成一次上传提交（弹窗由 ImageView 统一渲染） */
async function submitUploadFromDialog(
  wrapper: VueWrapper,
  file: File,
  query = '',
): Promise<void> {
  visual.openDialog()
  await nextTick()
  await vi.waitFor(() => {
    expect(wrapper.find('input[type="file"]').exists()).toBe(true)
  })
  const input = wrapper.find('input[type="file"]')
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
  await input.trigger('change')
  await vi.waitFor(() => {
    expect(wrapper.find('.file-preview__thumb').exists()).toBe(true)
  })
  if (query) {
    await wrapper.find('.modal input[type="text"]').setValue(query)
  }
  buttonByText(wrapper, '开始搜图').click()
}

beforeEach(() => {
  mockedSearchImages.mockReset()
  imageSearch.reset()
  visual.closeDialog()
  settingsStore.resetAll()
  usageStore.resetUsage()
  uiStore.closeApiKeyModal()
  uiStore.closeErrorModal()
  uiStore.dismissToast()
  window.localStorage.clear()
  window.history.replaceState(null, '', '/')
  route.syncFromLocation()
})

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()!.unmount()
  document.body.innerHTML = ''
  visual.closeDialog()
  imageSearch.reset()
})

describe('ImageResultCard：候选回退与来源链接', () => {
  it('渲染懒加载缩略图、四比三媒体按钮、标题与始终可见的来源链接', async () => {
    const result = makeImageResult()
    const wrapper = track(mount(ImageResultCard, { props: { result } }))
    const img = wrapper.find('.image-card__img')

    expect(img.attributes('src')).toBe(result.image.thumbnail_url)
    expect(img.attributes('alt')).toBe(result.image.image_alt)
    expect(img.attributes('loading')).toBe('lazy')
    expect(img.attributes('decoding')).toBe('async')
    expect(img.attributes('referrerpolicy')).toBe('no-referrer')

    const media = wrapper.find('.image-card__media')
    expect(media.element.tagName).toBe('BUTTON')
    expect(media.attributes('type')).toBe('button')
    expect(media.attributes('aria-label')).toContain('窗台上的橘猫')

    const titleLink = wrapper.find('.image-card__title a')
    expect(titleLink.text()).toBe('窗台上的橘猫')
    expect(titleLink.attributes('href')).toBe(result.url)
    expect(titleLink.attributes('target')).toBe('_blank')
    expect(titleLink.attributes('rel')).toBe('noopener noreferrer')

    const source = wrapper.find('.image-card__source')
    expect(source.attributes('href')).toBe(result.url)
    expect(source.attributes('target')).toBe('_blank')
    expect(source.attributes('rel')).toBe('noopener noreferrer')
    expect(source.text()).toContain('示例站点')
    expect(source.find('.icon').exists()).toBe(true)

    await media.trigger('click')
    expect(wrapper.emitted('open')).toHaveLength(1)
  })

  it('图片加载失败依次回退 url → originurl，全部失败显示占位并保留来源信息', async () => {
    const result = makeImageResult()
    const wrapper = track(mount(ImageResultCard, { props: { result } }))

    expect(wrapper.find('.image-card__img').attributes('src')).toBe(result.image.thumbnail_url)
    await wrapper.find('.image-card__img').trigger('error')
    await nextTick()
    expect(wrapper.find('.image-card__img').attributes('src')).toBe(result.image.url)
    await wrapper.find('.image-card__img').trigger('error')
    await nextTick()
    expect(wrapper.find('.image-card__img').attributes('src')).toBe(result.image.originurl)
    await wrapper.find('.image-card__img').trigger('error')
    await nextTick()

    expect(wrapper.find('.image-card__img').exists()).toBe(false)
    expect(wrapper.text()).toContain('图片暂不可用')
    expect(wrapper.find('.image-card__source').attributes('href')).toBe(result.url)
    expect(wrapper.find('.image-card__title a').attributes('href')).toBe(result.url)
  })

  it('站点名为空时回退到去掉 www 的主机名；无合法候选直接显示占位', () => {
    const result = makeImageResult(
      { site_name: '', url: 'https://www.example.org/gallery/cat' },
      { url: '', thumbnail_url: '', originurl: 'javascript:alert(1)' },
    )
    const wrapper = track(mount(ImageResultCard, { props: { result } }))
    expect(wrapper.find('.image-card__img').exists()).toBe(false)
    expect(wrapper.text()).toContain('图片暂不可用')
    expect(wrapper.find('.image-card__source').text()).toContain('example.org')
    expect(wrapper.find('.image-card__source').text()).not.toContain('www.')
  })
})

describe('ImageResultsHeader：状态与来源', () => {
  it('依次展示等待、缺 Key、加载、条数耗时与失败状态，不提供排序按钮', async () => {
    const wrapper = track(mount(ImageResultsHeader))
    expect(wrapper.text()).toContain('等待搜图')
    expect(wrapper.find('.image-results-header__status').attributes('aria-live')).toBe('polite')
    expect(wrapper.find('.image-results-header__source').exists()).toBe(false)

    void imageSearch.runText('橘猫')
    await nextTick()
    expect(wrapper.text()).toContain('需要配置 API Key')
    expect(wrapper.text()).toContain('文搜图')
    expect(wrapper.find('.image-results-header__query').text()).toBe('橘猫')
    uiStore.closeApiKeyModal()

    settingsStore.update({ apiKey: 'sk-header' })
    let resolveSearch!: (value: ImageSearchResult[]) => void
    mockedSearchImages.mockImplementationOnce(
      () => new Promise<ImageSearchResult[]>((resolve) => { resolveSearch = resolve }),
    )
    const run = imageSearch.runText('橘猫')
    await nextTick()
    expect(wrapper.text()).toContain('正在搜图')

    resolveSearch([makeImageResult(), makeImageResult({ title: '第二张' })])
    await run
    await nextTick()
    imageSearch.elapsedMs.value = 1200
    await nextTick()
    expect(wrapper.text()).toContain('找到 2 张图片')
    expect(wrapper.text()).toContain('耗时 1.2 秒')
    expect(wrapper.find('[aria-label="结果排序"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('排序')

    mockedSearchImages.mockRejectedValueOnce(new Error('图片服务不可用'))
    await imageSearch.runText('失败查询')
    await nextTick()
    expect(wrapper.text()).toContain('搜图失败')
    expect(wrapper.text()).not.toContain('找到')
    uiStore.closeErrorModal()
  })

  it('图搜图来源显示预览缩略图与辅助文本，预览失败降级为图标', async () => {
    settingsStore.update({ apiKey: 'sk-header' })
    mockedSearchImages.mockResolvedValue([])
    await imageSearch.runByUrl('https://example.com/query.png', '同款海报')
    const wrapper = track(mount(ImageResultsHeader))
    await nextTick()

    const preview = wrapper.find('.image-results-header__preview')
    expect(preview.element.tagName).toBe('IMG')
    expect(preview.attributes('src')).toBe('https://example.com/query.png')
    expect(wrapper.text()).toContain('以图搜图')
    expect(wrapper.find('.image-results-header__query').text()).toContain('同款海报')

    await preview.trigger('error')
    await nextTick()
    const fallback = wrapper.find('.image-results-header__preview')
    expect(fallback.element.tagName).toBe('SPAN')
    expect(wrapper.text()).toContain('以图搜图')
    expect(wrapper.text()).not.toContain('文搜图')
  })
})

describe('ImageResultsSkeleton / ImageEmptyState', () => {
  it('骨架绘制 12 个装饰卡片并对读屏隐藏', () => {
    const wrapper = track(mount(ImageResultsSkeleton))
    expect(wrapper.attributes('aria-hidden')).toBe('true')
    expect(wrapper.findAll('.image-skeleton__card')).toHaveLength(12)
    expect(wrapper.findAll('.image-skeleton__media')).toHaveLength(12)
    expect(wrapper.text()).toBe('')
  })

  it('空状态按来源区分文案，不提供清除筛选按钮', async () => {
    const wrapper = track(
      mount(ImageEmptyState, { props: { source: { kind: 'text', query: '橘猫' } } }),
    )
    expect(wrapper.text()).toContain('没有与「橘猫」匹配的图片')
    expect(wrapper.text()).toContain('更换关键词')
    expect(wrapper.text()).not.toContain('清除筛选')
    expect(wrapper.find('button').exists()).toBe(false)

    await wrapper.setProps({ source: { kind: 'url', query: '同款' } })
    expect(wrapper.text()).toContain('没有找到相似的图片')
    expect(wrapper.text()).not.toContain('没有与')
    expect(wrapper.text()).toContain('换一张图片')
    expect(wrapper.find('button').exists()).toBe(false)

    await wrapper.setProps({ source: { kind: 'file', query: '' } })
    expect(wrapper.text()).toContain('没有找到相似的图片')
  })
})

const SAMPLE_RESULTS: ImageSearchResult[] = [
  makeImageResult(
    { title: '橘猫一', url: 'https://example.com/a', snippet: '第一张摘要', site_name: '站点A', date: '2026-12-01' },
    {
      url: 'https://img.example.com/a-large.jpg',
      thumbnail_url: 'https://thumb.example.com/a-thumb.jpg',
      originurl: 'https://origin.example.com/a-original.jpg',
      image_alt: '橘猫图片说明一',
    },
  ),
  makeImageResult(
    { title: '橘猫二', url: 'https://example.com/b', snippet: '第二张摘要', site_name: '站点B', date: '2026-11-02' },
    {
      url: 'https://img.example.com/b-large.jpg',
      thumbnail_url: 'https://thumb.example.com/b-thumb.jpg',
      originurl: 'https://origin.example.com/b-original.jpg',
      image_alt: '橘猫图片说明二',
    },
  ),
  makeImageResult(
    { title: '橘猫三', url: 'https://example.com/c', snippet: '第三张摘要', site_name: '站点C', date: '2026-10-03' },
    {
      url: 'https://img.example.com/c-large.jpg',
      thumbnail_url: 'https://thumb.example.com/c-thumb.jpg',
      originurl: 'https://origin.example.com/c-original.jpg',
      image_alt: '橘猫图片说明三',
    },
  ),
]

describe('ImageResultsGrid 与 ImageLightbox', () => {
  it('渲染 ol 网格，点击卡片打开灯箱并展示来源信息，按钮与方向键循环切换，关闭后隐藏', async () => {
    const wrapper = mountWithTeleport(ImageResultsGrid, { props: { results: SAMPLE_RESULTS } })
    expect(wrapper.find('ol').exists()).toBe(true)
    expect(wrapper.findAll('.image-results-grid__item')).toHaveLength(3)
    expect(wrapper.findAll('.image-card')).toHaveLength(3)
    expect(wrapper.find('.modal').exists()).toBe(false)

    await wrapper.findAll('.image-card__media')[0]!.trigger('click')
    await nextTick()
    expect(wrapper.find('.modal').exists()).toBe(true)
    expect(wrapper.find('[role="dialog"]').attributes('aria-labelledby')).toBeTruthy()
    expect(wrapper.find('.modal__title').text()).toBe('橘猫一')
    expect(wrapper.find('.lightbox__image').attributes('src')).toBe('https://img.example.com/a-large.jpg')
    expect(wrapper.find('.lightbox__image').attributes('alt')).toBe('橘猫图片说明一')
    expect(wrapper.find('.lightbox__counter').text()).toContain('1 / 3')

    const text = wrapper.text()
    expect(text).toContain('第一张摘要')
    expect(text).toContain('站点A')
    expect(text).toContain('2026-12-01')
    expect(text).toContain('橘猫图片说明一')
    const source = wrapper.findAll('a').find((link) => link.text().includes('访问来源页面'))
    expect(source?.attributes('href')).toBe('https://example.com/a')
    expect(source?.attributes('target')).toBe('_blank')
    expect(source?.attributes('rel')).toBe('noopener noreferrer')
    const origin = wrapper.findAll('a').find((link) => link.text().includes('查看原图'))
    expect(origin?.attributes('href')).toBe('https://origin.example.com/a-original.jpg')

    const next = wrapper.find('button[aria-label="下一张图片"]')
    const prev = wrapper.find('button[aria-label="上一张图片"]')
    expect(next.exists()).toBe(true)
    expect(prev.exists()).toBe(true)
    await next.trigger('click')
    await nextTick()
    expect(wrapper.find('.lightbox__counter').text()).toContain('2 / 3')
    expect(wrapper.find('.modal__title').text()).toBe('橘猫二')
    expect(wrapper.find('.lightbox__image').attributes('src')).toBe('https://img.example.com/b-large.jpg')
    await prev.trigger('click')
    await nextTick()
    expect(wrapper.find('.lightbox__counter').text()).toContain('1 / 3')

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }))
    await nextTick()
    expect(wrapper.find('.lightbox__counter').text()).toContain('3 / 3')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    await nextTick()
    expect(wrapper.find('.lightbox__counter').text()).toContain('1 / 3')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    await nextTick()
    expect(wrapper.find('.modal__title').text()).toBe('橘猫二')

    const input = document.createElement('input')
    document.body.appendChild(input)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    await nextTick()
    expect(wrapper.find('.lightbox__counter').text()).toContain('2 / 3')
    input.remove()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    expect(wrapper.find('.modal').exists()).toBe(false)
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    await nextTick()
    expect(wrapper.find('.modal').exists()).toBe(false)

    await wrapper.findAll('.image-card__media')[2]!.trigger('click')
    await nextTick()
    expect(wrapper.find('.lightbox__counter').text()).toContain('3 / 3')
  })

  it('灯箱按 url → thumbnail_url → originurl 回退；全部失败显示占位，单图无切换按钮', async () => {
    const single = makeImageResult(
      { title: '单图标题' },
      {
        url: 'https://img.example.com/single-large.jpg',
        thumbnail_url: 'https://thumb.example.com/single-thumb.jpg',
        originurl: 'ftp://invalid.example.com/original.jpg',
        image_alt: '单图替代文本',
      },
    )
    const wrapper = mountWithTeleport(ImageLightbox, {
      props: { open: true, results: [single], index: 0 },
    })
    await nextTick()
    expect(wrapper.find('.lightbox__image').attributes('src')).toBe('https://img.example.com/single-large.jpg')
    expect(wrapper.find('.lightbox__counter').text()).toContain('1 / 1')
    expect(wrapper.find('button[aria-label="下一张图片"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('查看原图')

    await wrapper.find('.lightbox__image').trigger('error')
    await nextTick()
    expect(wrapper.find('.lightbox__image').attributes('src')).toBe('https://thumb.example.com/single-thumb.jpg')
    await wrapper.find('.lightbox__image').trigger('error')
    await nextTick()
    expect(wrapper.find('.lightbox__image').exists()).toBe(false)
    expect(wrapper.text()).toContain('图片暂不可用')
    expect(wrapper.findAll('a').find((link) => link.text().includes('访问来源页面'))?.attributes('href')).toBe(
      'https://example.com/posts/cat',
    )

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    await nextTick()
    expect(wrapper.find('.lightbox__counter').text()).toContain('1 / 1')
  })

  it('结果替换且选中下标越界时关闭灯箱', async () => {
    const wrapper = mountWithTeleport(ImageResultsGrid, { props: { results: SAMPLE_RESULTS } })
    await wrapper.findAll('.image-card__media')[2]!.trigger('click')
    await nextTick()
    expect(wrapper.find('.lightbox__counter').text()).toContain('3 / 3')

    await wrapper.setProps({ results: SAMPLE_RESULTS.slice(0, 1) })
    await nextTick()
    expect(wrapper.find('.modal').exists()).toBe(false)
    expect(wrapper.findAll('.image-card')).toHaveLength(1)
  })

  it('灯箱始终保持挂载；Esc 与关闭按钮关闭后焦点归还给触发它的媒体按钮', async () => {
    const wrapper = mountWithTeleport(ImageResultsGrid, { props: { results: SAMPLE_RESULTS } })
    // 关闭态灯箱仍在组件树中，但不渲染弹窗 DOM
    expect(wrapper.findComponent(ImageLightbox).exists()).toBe(true)
    expect(wrapper.find('.modal').exists()).toBe(false)

    const trigger = wrapper.findAll('.image-card__media')[0]!
    const triggerEl = trigger.element as HTMLButtonElement
    triggerEl.focus()
    expect(document.activeElement).toBe(triggerEl)

    await trigger.trigger('click')
    await nextTick()
    await nextTick()
    expect(wrapper.find('.modal').exists()).toBe(true)
    expect(document.activeElement).not.toBe(triggerEl)

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await nextTick()
    await flushPromises()
    await nextTick()
    expect(wrapper.find('.modal').exists()).toBe(false)
    expect(document.activeElement).toBe(triggerEl)

    // 再次打开并通过关闭按钮关闭，焦点同样归还
    await trigger.trigger('click')
    await nextTick()
    await nextTick()
    expect(wrapper.find('.modal').exists()).toBe(true)
    await wrapper.find('.modal__close').trigger('click')
    await nextTick()
    await flushPromises()
    await nextTick()
    expect(wrapper.find('.modal').exists()).toBe(false)
    expect(document.activeElement).toBe(triggerEl)
  })
})

describe('ImageView：首页 hero、状态区与弹窗编排', () => {
  it('无会话时展示图像首页 hero、模式页签与上传入口；卸载时关闭弹窗单例', async () => {
    setLocation('?image=')
    const wrapper = mountWithTeleport(ImageView)
    await nextTick()

    expect(wrapper.find('.image-home').exists()).toBe(true)
    expect(wrapper.find('h1').text()).toBe('图像搜索')
    expect(wrapper.find('.image-results').exists()).toBe(false)
    const tabs = wrapper.findAll('.search-mode-tabs__item')
    expect(tabs[1]?.attributes('aria-current')).toBe('page')
    expect(wrapper.find('.image-search-bar input').exists()).toBe(true)
    expect(wrapper.text()).toContain('支持上传图片、图片链接与剪贴板粘贴')
    expect(wrapper.text()).toContain('图片结果来自公开网页')
    expect(wrapper.find('.ai-mode-toggle').exists()).toBe(false)
    expect(wrapper.text()).not.toMatch(/AI/)
    expect(wrapper.findComponent(ImageToImageDialog).exists()).toBe(true)
    expect(mockedSearchImages).not.toHaveBeenCalled()

    const upload = buttonByText(wrapper, '上传图片，以图搜图')
    upload.click()
    await nextTick()
    expect(visual.open.value).toBe(true)
    expect(wrapper.find('.modal__title').text()).toBe('以图搜图')

    untrack(wrapper)
    wrapper.unmount()
    expect(visual.open.value).toBe(false)
  })

  it('加载中显示骨架与 aria-busy，完成后展示结果计数和网格且无 AI 控件', async () => {
    setLocation('?image=橘猫')
    settingsStore.update({ apiKey: 'sk-view' })
    let resolveSearch!: (value: ImageSearchResult[]) => void
    mockedSearchImages.mockImplementationOnce(
      () => new Promise<ImageSearchResult[]>((resolve) => { resolveSearch = resolve }),
    )
    const pending = imageSearch.runText('橘猫')
    const wrapper = mountWithTeleport(ImageView)
    await nextTick()

    expect(wrapper.find('.image-results').exists()).toBe(true)
    expect(wrapper.find('h1.visually-hidden').text()).toBe('图像搜索结果')
    expect(wrapper.find('.image-results-header').text()).toContain('正在搜图')
    expect(wrapper.find('.image-results__body').attributes('aria-busy')).toBe('true')
    expect(wrapper.findAll('.image-skeleton__card').length).toBeGreaterThanOrEqual(10)

    resolveSearch([makeImageResult(), makeImageResult({ title: '第二张', url: 'https://example.com/two' })])
    await pending
    await nextTick()
    expect(wrapper.find('.image-skeleton').exists()).toBe(false)
    expect(wrapper.find('.image-results__body').attributes('aria-busy')).toBeUndefined()
    expect(wrapper.find('.image-results-header').text()).toContain('找到 2 张图片')
    expect(wrapper.findAll('.image-card')).toHaveLength(2)
    expect(wrapper.find('.ai-mode-toggle').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('AI')
    expect(mockedSearchImages).toHaveBeenCalledTimes(1)
  })

  it('缺 Key 显示 KeyRequiredState，配置 Key 后自动重试并展示结果', async () => {
    setLocation('?image=橘猫')
    mockedSearchImages.mockResolvedValue([makeImageResult()])
    await imageSearch.runText('橘猫')
    const wrapper = mountWithTeleport(ImageView)
    await nextTick()

    expect(wrapper.text()).toContain('需要配置 API Key')
    const configure = wrapper.find('.key-required button.btn--primary')
    expect(configure.text()).toContain('配置 API Key')
    await configure.trigger('click')
    await nextTick()
    expect(uiStore.ui.apiKeyModal.open).toBe(true)

    uiStore.saveApiKey('sk-view')
    await vi.waitFor(() => {
      expect(wrapper.findAll('.image-card')).toHaveLength(1)
    })
    expect(mockedSearchImages).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('找到 1 张图片')
    expect(wrapper.find('.key-required').exists()).toBe(false)
  })

  it('失败时显示“图片搜索失败”，点击重试后重新请求并展示结果', async () => {
    setLocation('?image=橘猫')
    settingsStore.update({ apiKey: 'sk-view' })
    mockedSearchImages.mockRejectedValueOnce(new Error('图片服务暂时不可用'))
    await imageSearch.runText('橘猫')
    const wrapper = mountWithTeleport(ImageView)
    await nextTick()

    expect(wrapper.find('.error-state').exists()).toBe(true)
    expect(wrapper.find('.error-state__title').text()).toBe('图片搜索失败')
    expect(wrapper.find('.error-state__retry').exists()).toBe(true)
    uiStore.closeErrorModal()

    mockedSearchImages.mockResolvedValueOnce([makeImageResult()])
    await wrapper.find('.error-state__retry').trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.findAll('.image-card')).toHaveLength(1)
    })
    expect(mockedSearchImages).toHaveBeenCalledTimes(2)
    expect(wrapper.find('.error-state').exists()).toBe(false)
  })

  it('文搜图与图搜图的空结果分别展示对应文案', async () => {
    setLocation('?image=寂寞的独角兽')
    settingsStore.update({ apiKey: 'sk-view' })
    mockedSearchImages.mockResolvedValue([])
    await imageSearch.runText('寂寞的独角兽')
    const wrapper = mountWithTeleport(ImageView)
    await nextTick()

    expect(wrapper.find('.image-empty').exists()).toBe(true)
    expect(wrapper.text()).toContain('没有与「寂寞的独角兽」匹配的图片')
    expect(wrapper.text()).toContain('找到 0 张图片')
    expect(wrapper.find('.image-empty button').exists()).toBe(false)

    await imageSearch.runByUrl('https://example.com/query.png', '')
    await nextTick()
    expect(wrapper.text()).toContain('没有找到相似的图片')
    expect(wrapper.text()).not.toContain('没有与「')
    expect(wrapper.find('.image-results-header').text()).toContain('以图搜图')
  })

  it('弹窗提交 URL：写入路由与图像历史并关闭弹窗，由 App watcher 发起搜索', async () => {
    setLocation('?image=')
    const wrapper = mountWithTeleport(ImageView)
    await nextTick()
    await wrapper.find('.image-home__visual-btn').trigger('click')
    await nextTick()
    await wrapper.findAll('[role="tab"]')[1]!.trigger('click')
    await wrapper.find('.modal input[type="url"]').setValue('https://example.com/query.png')
    await wrapper.find('.modal input[type="text"]').setValue(' 同款海报 ')
    buttonByText(wrapper, '开始搜图').click()
    await nextTick()

    expect(route.imageQuery.value).toBe('同款海报')
    expect(route.imageUrl.value).toBe('https://example.com/query.png')
    const params = new URLSearchParams(window.location.search)
    expect(params.get('image')).toBe('同款海报')
    expect(params.get('imageUrl')).toBe('https://example.com/query.png')
    expect(visual.open.value).toBe(false)
    expect(readImageSearchHistory()).toEqual(['同款海报'])
    expect(mockedSearchImages).not.toHaveBeenCalled()
  })

  it('当前路由已是同一图片与文本时，弹窗再次提交强制刷新而不是重新导航', async () => {
    const url = 'https://example.com/query.png'
    setLocation(`?image=${encodeURIComponent('同款')}&imageUrl=${encodeURIComponent(url)}`)
    settingsStore.update({ apiKey: 'sk-view' })
    mockedSearchImages.mockResolvedValue([makeImageResult()])
    const wrapper = mountWithTeleport(ImageView)
    await imageSearch.runByUrl(url, '同款')
    await nextTick()
    expect(wrapper.findAll('.image-card')).toHaveLength(1)

    visual.openDialog()
    await nextTick()
    await wrapper.findAll('[role="tab"]')[1]!.trigger('click')
    await wrapper.find('.modal input[type="url"]').setValue(url)
    await wrapper.find('.modal input[type="text"]').setValue('同款')
    buttonByText(wrapper, '开始搜图').click()
    await flushPromises()
    await nextTick()

    expect(mockedSearchImages).toHaveBeenCalledTimes(2)
    expect(route.imageQuery.value).toBe('同款')
    expect(route.imageUrl.value).toBe(url)
    expect(visual.open.value).toBe(false)
    expect(readImageSearchHistory()).toEqual(['同款'])
  })

  it('上传图片提交：清掉旧查询路由，直接 runByImage，辅助文本只进历史不写入 URL', async () => {
    setLocation(`?image=${encodeURIComponent('旧词')}`)
    settingsStore.update({ apiKey: 'sk-view' })
    mockedSearchImages.mockResolvedValue([
      makeImageResult(),
      makeImageResult({ title: '第二张', url: 'https://example.com/two' }),
    ])
    const wrapper = mountWithTeleport(ImageView)
    await nextTick()
    await wrapper.find('.image-home__visual-btn').trigger('click')
    await nextTick()

    const file = new File(['hello'], 'cat.png', { type: 'image/png' })
    const input = wrapper.find('input[type="file"]')
    Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
    await input.trigger('change')
    await vi.waitFor(() => {
      expect(wrapper.find('.file-preview__thumb').exists()).toBe(true)
    })
    await wrapper.find('.modal input[type="text"]').setValue('辅助描述')
    buttonByText(wrapper, '开始搜图').click()
    await vi.waitFor(() => {
      expect(wrapper.findAll('.image-card')).toHaveLength(2)
    })

    const params = new URLSearchParams(window.location.search)
    expect(params.get('image')).toBe('')
    expect(params.has('imageUrl')).toBe(false)
    expect(window.location.search).not.toContain('辅助')
    expect(window.location.search).not.toContain('base64')
    expect(window.location.search).not.toContain('旧词')
    expect(mockedSearchImages).toHaveBeenCalledTimes(1)
    const request = mockedSearchImages.mock.calls[0]![1]
    expect(request).toMatchObject({
      type: 'image_to_image',
      query: '辅助描述',
      image: { base64: btoa('hello') },
    })
    if (request.type === 'image_to_image') {
      expect(request.image).not.toHaveProperty('url')
    }
    expect(readImageSearchHistory()).toEqual(['辅助描述'])
    expect(window.localStorage.getItem('deepsearch.image-history.v1')).not.toContain('base64')
    expect(visual.open.value).toBe(false)
    expect(imageSearch.source.value?.kind).toBe('file')
    expect(imageSearch.source.value?.previewUrl?.startsWith('data:image/png;base64,')).toBe(true)
    expect(imageSearch.hasSession.value).toBe(true)
  })

  it('上传搜索成功后再提交同一图片与辅助文本，仍调用 searchImages 刷新', async () => {
    setLocation('?image=')
    settingsStore.update({ apiKey: 'sk-view' })
    mockedSearchImages.mockResolvedValue([makeImageResult()])
    const wrapper = mountWithTeleport(ImageView)
    await nextTick()
    const file = new File(['hello'], 'cat.png', { type: 'image/png' })

    await submitUploadFromDialog(wrapper, file, '同款海报')
    await vi.waitFor(() => {
      expect(mockedSearchImages).toHaveBeenCalledTimes(1)
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('.image-card')).toHaveLength(1)
    })
    expect(imageSearch.loading.value).toBe(false)
    expect(imageSearch.searched.value).toBe(true)
    expect(imageSearch.error.value).toBeNull()
    expect(visual.open.value).toBe(false)

    // 弹窗每次打开都会重置输入，这里再次选取同一文件并填相同辅助文本
    await submitUploadFromDialog(wrapper, file, '同款海报')
    await vi.waitFor(() => {
      expect(mockedSearchImages).toHaveBeenCalledTimes(2)
    })
    expect(mockedSearchImages.mock.calls[1]?.[1]).toMatchObject({
      type: 'image_to_image',
      query: '同款海报',
      image: { base64: btoa('hello') },
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('.image-card')).toHaveLength(1)
    })
    expect(imageSearch.loading.value).toBe(false)
    expect(visual.open.value).toBe(false)
  })

  it('上传搜索失败后用同一图片与辅助文本再次提交，仍重新请求并恢复结果', async () => {
    setLocation('?image=')
    settingsStore.update({ apiKey: 'sk-view' })
    mockedSearchImages
      .mockRejectedValueOnce(new Error('上传搜索暂时失败'))
      .mockResolvedValueOnce([makeImageResult()])
    const wrapper = mountWithTeleport(ImageView)
    await nextTick()
    const file = new File(['hello'], 'cat.png', { type: 'image/png' })

    await submitUploadFromDialog(wrapper, file, '同款海报')
    await vi.waitFor(() => {
      expect(mockedSearchImages).toHaveBeenCalledTimes(1)
    })
    await vi.waitFor(() => {
      expect(wrapper.find('.error-state').exists()).toBe(true)
    })
    expect(imageSearch.error.value).not.toBeNull()
    expect(imageSearch.searched.value).toBe(true)
    expect(imageSearch.loading.value).toBe(false)
    expect(visual.open.value).toBe(false)
    uiStore.closeErrorModal()

    await submitUploadFromDialog(wrapper, file, '同款海报')
    await vi.waitFor(() => {
      expect(mockedSearchImages).toHaveBeenCalledTimes(2)
    })
    expect(mockedSearchImages.mock.calls[1]?.[1]).toMatchObject({
      type: 'image_to_image',
      query: '同款海报',
      image: { base64: btoa('hello') },
    })
    await vi.waitFor(() => {
      expect(wrapper.findAll('.image-card')).toHaveLength(1)
    })
    expect(wrapper.find('.error-state').exists()).toBe(false)
    expect(imageSearch.error.value).toBeNull()
    expect(imageSearch.loading.value).toBe(false)
    expect(visual.open.value).toBe(false)
  })
})
