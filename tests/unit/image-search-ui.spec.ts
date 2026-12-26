import { flushPromises, mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

import ImageSearchBar from '@/components/image/ImageSearchBar.vue'
import ImageToImageDialog from '@/components/image/ImageToImageDialog.vue'
import type { ImageToImagePayload } from '@/components/image/ImageToImageDialog.vue'
import SearchModeTabs from '@/components/search/SearchModeTabs.vue'
import { useImageSearch } from '@/composables/useImageSearch'
import { useImageVisualSearch } from '@/composables/useImageVisualSearch'
import { useQueryRoute } from '@/composables/useQueryRoute'
import { searchImages } from '@/lib/api'
import { IMAGE_ACCEPT_ATTR, readImageFileAsDataUrl } from '@/lib/imageSearch'
import { readImageSearchHistory } from '@/lib/imageSearchHistory'
import { STORAGE_KEYS } from '@/lib/storage'
import { useSettings } from '@/stores/settings'
import { useUi } from '@/stores/ui'
import { useUsage } from '@/stores/usage'
import type { ImageSearchResult } from '@/types'

/**
 * 图像搜索 UI（入口与输入）：
 * - ImageSearchBar 的校验、路由、历史、同词强制刷新与相机入口；
 * - SearchModeTabs 的 aria-current 与导航；
 * - ImageToImageDialog 的 URL / 文件 / 拖放 / 粘贴、并发读取与重置。
 * searchImages 被 mock；其余图像校验与历史逻辑使用真实实现。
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

function mountBar(compact = false): VueWrapper {
  return track(
    mount(ImageSearchBar, {
      props: { compact },
      attachTo: document.body,
    }),
  )
}

function mountDialog(open = true): VueWrapper {
  return track(
    mount(ImageToImageDialog, {
      props: { open },
      global: { stubs: { teleport: true } },
      attachTo: document.body,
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

async function selectFile(wrapper: VueWrapper, file: File): Promise<void> {
  const input = wrapper.find('input[type="file"]')
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
  await input.trigger('change')
}

interface FakeClipboardItem {
  kind: string
  type: string
  getAsFile: () => File | null
}

function createPasteEvent(items: FakeClipboardItem[], files: File[] = []): Event {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: { items, files } })
  return event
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
  vi.unstubAllGlobals()
  visual.closeDialog()
  imageSearch.reset()
})

describe('ImageSearchBar：校验、历史与提交', () => {
  it('空查询与超长查询显示行内提示，不请求也不导航', async () => {
    settingsStore.update({ apiKey: 'sk-ui-test' })
    const wrapper = mountBar()
    const input = wrapper.find('input[type="search"]')

    await wrapper.find('form').trigger('submit')
    await nextTick()

    expect(mockedSearchImages).not.toHaveBeenCalled()
    expect(window.location.search).toBe('')
    expect(route.imageQuery.value).toBeNull()
    expect(wrapper.find('[role="status"]').text()).toContain('请输入图像搜索内容')
    expect(input.attributes('aria-invalid')).toBe('true')

    await input.setValue('图'.repeat(10001))
    await nextTick()
    expect(wrapper.find('[role="status"]').text()).toContain('10000')
    expect(wrapper.find('[role="status"]').text()).toContain('10001')

    await wrapper.find('form').trigger('submit')
    await nextTick()
    expect(mockedSearchImages).not.toHaveBeenCalled()
    expect(route.imageQuery.value).toBeNull()
    expect(readImageSearchHistory()).toEqual([])
  })

  it('合法提交写入图像历史并导航，datalist 只读取图像历史', async () => {
    window.localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(['网页历史']))
    window.localStorage.setItem(STORAGE_KEYS.imageHistory, JSON.stringify(['旧橘猫']))
    const wrapper = mountBar()
    await nextTick()
    const input = wrapper.find('input[type="search"]')
    const listId = input.attributes('list')

    expect(listId).toBeTruthy()
    expect(wrapper.find('datalist').attributes('id')).toBe(listId)
    expect(wrapper.findAll('datalist option').map((option) => option.attributes('value'))).toEqual([
      '旧橘猫',
    ])

    await input.setValue('  橘猫  ')
    const blurSpy = vi.spyOn(input.element as HTMLInputElement, 'blur')
    await wrapper.find('form').trigger('submit')
    await nextTick()

    expect(mockedSearchImages).not.toHaveBeenCalled()
    expect(route.imageQuery.value).toBe('橘猫')
    expect(window.location.search).toBe('?image=%E6%A9%98%E7%8C%AB')
    expect(readImageSearchHistory()).toEqual(['橘猫', '旧橘猫'])
    expect(readImageSearchHistory()).not.toContain('网页历史')
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEYS.history) ?? 'null')).toEqual([
      '网页历史',
    ])
    expect(
      wrapper.findAll('datalist option').map((option) => option.attributes('value')),
    ).toEqual(['橘猫', '旧橘猫'])
    expect(blurSpy).toHaveBeenCalled()
  })

  it('同一查询再次提交走 runText force 重新请求', async () => {
    settingsStore.update({ apiKey: 'sk-ui-test' })
    mockedSearchImages.mockResolvedValue([makeImageResult()])
    window.history.replaceState(null, '', '/?image=cat')
    route.syncFromLocation()
    imageSearch.reset()
    const wrapper = mountBar()
    const input = wrapper.find('input[type="search"]')
    expect((input.element as HTMLInputElement).value).toBe('cat')

    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(mockedSearchImages).toHaveBeenCalledTimes(1)
    expect(mockedSearchImages.mock.calls[0]?.[1]).toMatchObject({
      type: 'text_to_image',
      query: 'cat',
    })
    expect(imageSearch.results.value).toHaveLength(1)
    expect(window.location.search).toBe('?image=cat')

    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(mockedSearchImages).toHaveBeenCalledTimes(2)
    expect(mockedSearchImages.mock.calls[1]?.[1]).toMatchObject({
      type: 'text_to_image',
      query: 'cat',
    })
    expect(imageSearch.results.value).toHaveLength(1)
  })

  it('清除按钮清空输入并恢复焦点；相机按钮打开以图搜图单例', async () => {
    const wrapper = mountBar(true)
    expect(wrapper.find('.image-search-bar').classes()).toContain('image-search-bar--compact')
    const input = wrapper.find('input[type="search"]')
    await input.setValue('橘猫')
    const clear = wrapper.find('.image-search-bar__clear')
    expect(clear.exists()).toBe(true)
    await clear.trigger('click')
    await nextTick()
    expect((input.element as HTMLInputElement).value).toBe('')
    expect(document.activeElement).toBe(input.element)

    const camera = wrapper.find('.image-search-bar__visual')
    expect(camera.attributes('aria-label')).toBe('以图搜图')
    expect(visual.open.value).toBe(false)
    await camera.trigger('click')
    expect(visual.open.value).toBe(true)
  })

  it('不包含 AI 开关、AI 摘要或外部引擎按钮', () => {
    const wrapper = mountBar()
    expect(wrapper.find('.ai-mode-toggle').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('AI')
    expect(wrapper.text()).not.toContain('摘要')
    expect(wrapper.find('[aria-label="以图搜图"]').exists()).toBe(true)
    expect(wrapper.find('.engine-button').exists()).toBe(false)
  })
})

describe('SearchModeTabs：模式切换', () => {
  it('按 active 标记 aria-current，并从首页进入图像首页', async () => {
    const wrapper = track(mount(SearchModeTabs, { props: { active: 'web' } }))
    const tabs = wrapper.findAll('.search-mode-tabs__item')
    expect(tabs).toHaveLength(2)
    expect(tabs[0]?.attributes('aria-current')).toBe('page')
    expect(tabs[1]?.attributes('aria-current')).toBeUndefined()
    expect(tabs[0]?.attributes('href')).toBe('/')
    expect(tabs[1]?.attributes('href')).toBe('/?image=')

    await tabs[1]!.trigger('click')
    await nextTick()
    expect(route.isImageMode.value).toBe(true)
    expect(route.imageQuery.value).toBe('')
    expect(window.location.search).toBe('?image=')
  })

  it('图像首页点击网页搜索返回首页并清除图像状态', async () => {
    window.history.replaceState(null, '', '/?image=cat')
    route.syncFromLocation()
    const wrapper = track(mount(SearchModeTabs, { props: { active: 'image' } }))
    const tabs = wrapper.findAll('.search-mode-tabs__item')
    expect(tabs[1]?.attributes('aria-current')).toBe('page')
    expect(tabs[1]?.attributes('href')).toBe('/?image=')

    await tabs[0]!.trigger('click')
    await nextTick()
    expect(route.isImageMode.value).toBe(false)
    expect(route.query.value).toBe('')
    expect(window.location.search).toBe('')
  })
})

describe('ImageToImageDialog：链接与上传', () => {
  it('URL 非法时提示且不能提交；合法 URL 与可选文本 emit 正确形状', async () => {
    const wrapper = mountDialog(true)
    await wrapper.findAll('[role="tab"]')[1]!.trigger('click')
    const urlInput = wrapper.find('input[type="url"]')
    const submit = buttonByText(wrapper, '开始搜图')

    expect(submit.disabled).toBe(true)
    await urlInput.setValue('ftp://example.com/a.jpg')
    await nextTick()
    expect(wrapper.text()).toContain('图片链接仅支持 http 或 https 地址')
    expect(urlInput.attributes('aria-invalid')).toBe('true')
    expect(submit.disabled).toBe(true)

    await urlInput.setValue('https://example.com/cat.png')
    await nextTick()
    expect(wrapper.text()).not.toContain('图片链接仅支持')
    expect(wrapper.find('.visual-url-preview__img').attributes('src')).toBe(
      'https://example.com/cat.png',
    )
    expect(submit.disabled).toBe(false)

    const queryInput = wrapper.find('input[type="text"]')
    await queryInput.setValue('x'.repeat(10001))
    await nextTick()
    expect(wrapper.text()).toContain('10000')
    expect(submit.disabled).toBe(true)

    await queryInput.setValue(' 同款海报 ')
    await nextTick()
    expect(submit.disabled).toBe(false)
    submit.click()
    await nextTick()

    const emitted = wrapper.emitted('submit') as ImageToImagePayload[][] | undefined
    expect(emitted).toHaveLength(1)
    expect(emitted?.[0]?.[0]).toEqual({
      mode: 'url',
      url: 'https://example.com/cat.png',
      query: '同款海报',
    })
  })

  it('上传 PNG：校验格式与大小、读取 data URL、预览并可提交文件 payload', async () => {
    const wrapper = mountDialog(true)
    const input = wrapper.find('input[type="file"]')
    expect(input.attributes('accept')).toBe(IMAGE_ACCEPT_ATTR)
    const submit = buttonByText(wrapper, '开始搜图')
    expect(submit.disabled).toBe(true)

    await selectFile(wrapper, new File(['notes'], 'notes.txt', { type: 'text/plain' }))
    expect(wrapper.text()).toContain('仅支持 JPEG、PNG、GIF、WebP 格式的图片')
    expect(submit.disabled).toBe(true)

    const oversized = new File(['x'], 'big.png', { type: 'image/png' })
    Object.defineProperty(oversized, 'size', { value: 32 * 1024 * 1024 + 1 })
    await selectFile(wrapper, oversized)
    expect(wrapper.text()).toContain('图片文件不能超过 32 MB')
    expect(submit.disabled).toBe(true)

    const file = new File(['hello'], 'cat.png', { type: 'image/png' })
    const expected = await readImageFileAsDataUrl(file)
    await selectFile(wrapper, file)
    await vi.waitFor(() => {
      expect(wrapper.find('.file-preview__thumb').exists()).toBe(true)
    })
    expect(wrapper.text()).toContain('cat.png')
    expect(wrapper.find('.file-preview__thumb').attributes('src')).toBe(expected.dataUrl)
    expect(wrapper.text()).not.toContain('仅支持 JPEG')
    expect(submit.disabled).toBe(false)

    await wrapper.find('input[type="text"]').setValue('橘猫同款')
    submit.click()
    await nextTick()
    const emitted = wrapper.emitted('submit') as ImageToImagePayload[][] | undefined
    expect(emitted?.[0]?.[0]).toEqual({ mode: 'file', file: expected, query: '橘猫同款' })
    expect(expected.base64.startsWith('data:')).toBe(false)

    buttonByText(wrapper, '移除').click()
    await nextTick()
    expect(wrapper.find('.file-preview__thumb').exists()).toBe(false)
    expect(wrapper.find('.visual-upload__zone').exists()).toBe(true)
    expect(submit.disabled).toBe(true)
  })

  it('拖放图片：dragover 高亮，drop 后读取并预览', async () => {
    const wrapper = mountDialog(true)
    const zone = wrapper.find('.visual-upload')
    await zone.trigger('dragenter')
    expect(zone.classes()).toContain('visual-upload--active')

    const file = new File(['drop'], 'dropped.png', { type: 'image/png' })
    const drop = new Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(drop, 'dataTransfer', { value: { files: [file] } })
    zone.element.dispatchEvent(drop)
    await vi.waitFor(() => {
      expect(wrapper.find('.file-preview__thumb').exists()).toBe(true)
    })
    expect(drop.defaultPrevented).toBe(true)
    expect(zone.classes()).not.toContain('visual-upload--active')
    expect(wrapper.text()).toContain('dropped.png')
  })

  it('只有含图片文件的粘贴才被接管；关闭后移除监听，重新打开恢复并重置', async () => {
    const wrapper = mountDialog(true)
    const textPaste = createPasteEvent([
      { kind: 'string', type: 'text/plain', getAsFile: () => null },
    ])
    window.dispatchEvent(textPaste)
    await nextTick()
    expect(textPaste.defaultPrevented).toBe(false)
    expect(wrapper.find('.file-preview__thumb').exists()).toBe(false)

    const file = new File(['paste'], 'pasted.png', { type: 'image/png' })
    const imagePaste = createPasteEvent(
      [{ kind: 'file', type: 'image/png', getAsFile: () => file }],
      [file],
    )
    window.dispatchEvent(imagePaste)
    await vi.waitFor(() => {
      expect(wrapper.find('.file-preview__thumb').exists()).toBe(true)
    })
    expect(imagePaste.defaultPrevented).toBe(true)
    expect(wrapper.text()).toContain('pasted.png')

    await wrapper.setProps({ open: false })
    const ignoredPaste = createPasteEvent(
      [{ kind: 'file', type: 'image/png', getAsFile: () => file }],
      [file],
    )
    window.dispatchEvent(ignoredPaste)
    await nextTick()
    expect(ignoredPaste.defaultPrevented).toBe(false)

    await wrapper.setProps({ open: true })
    expect(wrapper.find('.file-preview__thumb').exists()).toBe(false)
    expect(wrapper.find('.visual-upload__zone').exists()).toBe(true)
    expect(buttonByText(wrapper, '开始搜图').disabled).toBe(true)

    const reopenedPaste = createPasteEvent(
      [{ kind: 'file', type: 'image/png', getAsFile: () => file }],
      [file],
    )
    window.dispatchEvent(reopenedPaste)
    await vi.waitFor(() => {
      expect(wrapper.find('.file-preview__thumb').exists()).toBe(true)
    })
    expect(reopenedPaste.defaultPrevented).toBe(true)
  })

  it('关闭再打开重置方式页签、URL、可选文本与错误，取消按钮通知父组件', async () => {
    const wrapper = mountDialog(true)
    await wrapper.findAll('[role="tab"]')[1]!.trigger('click')
    await wrapper.find('input[type="url"]').setValue('https://example.com/a.png')
    await wrapper.find('input[type="text"]').setValue('abc')

    buttonByText(wrapper, '取消').click()
    await nextTick()
    expect(wrapper.emitted('update:open')?.at(-1)).toEqual([false])

    await wrapper.setProps({ open: false })
    await wrapper.setProps({ open: true })
    expect(wrapper.find('.visual-upload__zone').exists()).toBe(true)
    expect(wrapper.find('input[type="url"]').exists()).toBe(false)
    expect((wrapper.find('input[type="text"]').element as HTMLInputElement).value).toBe('')
    expect(buttonByText(wrapper, '开始搜图').disabled).toBe(true)
  })

  it('读取失败时显示行内中文错误', async () => {
    class ErrorFileReader {
      result: string | null = null
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      onabort: (() => void) | null = null
      readAsDataURL(): void {
        this.onerror?.()
      }
    }
    vi.stubGlobal('FileReader', ErrorFileReader)
    const wrapper = mountDialog(true)
    await selectFile(wrapper, new File(['broken'], 'broken.png', { type: 'image/png' }))
    await vi.waitFor(() => {
      expect(wrapper.text()).toContain('读取图片失败，请重新选择文件')
    })
    expect(wrapper.find('.file-preview__thumb').exists()).toBe(false)
    expect(buttonByText(wrapper, '开始搜图').disabled).toBe(true)
  })

  it('连续选择两张图片时，先发起但后返回的读取结果不会覆盖新选择', async () => {
    class ControlledFileReader {
      static instances: ControlledFileReader[] = []
      result: string | null = null
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      onabort: (() => void) | null = null
      constructor() {
        ControlledFileReader.instances.push(this)
      }
      readAsDataURL(): void {
        // 由用例手动触发 onload
      }
      finish(dataUrl: string): void {
        this.result = dataUrl
        this.onload?.()
      }
    }
    vi.stubGlobal('FileReader', ControlledFileReader)
    ControlledFileReader.instances = []
    const wrapper = mountDialog(true)

    await selectFile(wrapper, new File(['first'], 'first.png', { type: 'image/png' }))
    await nextTick()
    expect(wrapper.text()).toContain('正在读取图片…')
    await selectFile(wrapper, new File(['second'], 'second.png', { type: 'image/png' }))
    expect(ControlledFileReader.instances).toHaveLength(2)

    ControlledFileReader.instances[0]!.finish('data:image/png;base64,Zmlyc3Q=')
    await flushPromises()
    await nextTick()
    expect(wrapper.find('.file-preview__thumb').exists()).toBe(false)

    ControlledFileReader.instances[1]!.finish('data:image/png;base64,c2Vjb25k')
    await flushPromises()
    await nextTick()
    expect(wrapper.text()).toContain('second.png')
    expect(wrapper.find('.file-preview__thumb').attributes('src')).toBe(
      'data:image/png;base64,c2Vjb25k',
    )
  })
})
