import { mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import DangerSection from '@/components/settings/DangerSection.vue'
import { useQueryRoute } from '@/composables/useQueryRoute'
import { addImageSearchHistory, readImageSearchHistory } from '@/lib/imageSearchHistory'
import { addSearchHistory, readSearchHistory } from '@/lib/searchHistory'
import { STORAGE_KEYS } from '@/lib/storage'
import { useSettings } from '@/stores/settings'
import { useUi } from '@/stores/ui'

const settingsStore = useSettings()
const uiStore = useUi()
const route = useQueryRoute()

let wrapper: VueWrapper | null = null

function findButton(label: string) {
  const button = wrapper?.findAll('button').find((item) => item.text().trim() === label)
  if (!button) throw new Error(`未找到按钮：${label}`)
  return button
}

beforeEach(() => {
  settingsStore.resetAll()
  uiStore.closeSettings()
  window.history.replaceState(null, '', '/')
  route.syncFromLocation()
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ''
})

describe('清空全部数据', () => {
  it('同时清除图像搜索历史与网页搜索历史', async () => {
    settingsStore.update({ apiKey: 'sk-secret', theme: 'dark' })
    addSearchHistory('deepseek')
    addImageSearchHistory('橘猫')
    window.history.replaceState(null, '', '/?q=deepseek')
    route.syncFromLocation()

    wrapper = mount(DangerSection, {
      global: { stubs: { teleport: true } },
      attachTo: document.body,
    })

    await findButton('清空数据').trigger('click')
    expect(wrapper.text()).toContain('确定清空全部本机数据？')
    await findButton('确认清空').trigger('click')
    await nextTick()

    expect(readSearchHistory()).toEqual([])
    expect(readImageSearchHistory()).toEqual([])
    expect(localStorage.getItem(STORAGE_KEYS.history)).toBeNull()
    expect(localStorage.getItem(STORAGE_KEYS.imageHistory)).toBeNull()
    expect(settingsStore.settings.apiKey).toBe('')
    expect(window.location.search).toBe('')
    expect(uiStore.ui.toast.message).toBe('已清空本机数据')
  })
})
