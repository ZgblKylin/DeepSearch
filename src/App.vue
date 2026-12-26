<script setup lang="ts">
import { defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import FooterDisclaimer from '@/components/layout/FooterDisclaimer.vue'
import TopBar from '@/components/layout/TopBar.vue'
import ResultsSkeleton from '@/components/results/ResultsSkeleton.vue'
import ApiKeyModal from '@/components/settings/ApiKeyModal.vue'
import ErrorModal from '@/components/settings/ErrorModal.vue'
import ToastHost from '@/components/ui/ToastHost.vue'
import { useAi } from '@/composables/useAi'
import { useImageSearch } from '@/composables/useImageSearch'
import { useQueryRoute } from '@/composables/useQueryRoute'
import { useSearch } from '@/composables/useSearch'
import { useTheme } from '@/composables/useTheme'
import { useSettings } from '@/stores/settings'
import { useUi } from '@/stores/ui'
import HomeView from '@/views/HomeView.vue'

/**
 * 结果页按需加载：首页首屏不需要结果列表、筛选栏与 AI 面板。
 *
 * 加载期间用搜索结果骨架衔接，避免容器被接管后出现空白帧。
 */
const ResultsView = defineAsyncComponent({
  loader: () => import('@/views/ResultsView.vue'),
  loadingComponent: ResultsSkeleton,
  delay: 0,
})

/** 图像页按需加载：不进入入口 chunk，也不在 index.html 中预加载 */
const ImageView = defineAsyncComponent(() => import('@/views/ImageView.vue'))

/** 设置面板按需加载：仅在打开时下载与执行 */
const SettingsPanel = defineAsyncComponent(() => import('@/components/settings/SettingsPanel.vue'))

const { query, imageQuery, imageUrl, isImageMode, syncFromLocation } = useQueryRoute()
const { settings, seedDevKey } = useSettings()
const { ui, showToast } = useUi()

/** 设置面板首次打开后才挂载，之后保留以维持关闭过渡 */
const settingsPanelRequested = ref(ui.settingsOpen)
watch(
  () => ui.settingsOpen,
  (open) => {
    if (open) settingsPanelRequested.value = true
  },
)
const {
  query: searchQuery,
  run: runSearch,
  cancel: cancelSearch,
  loading: searchLoading,
  results: searchResults,
  searched,
} = useSearch()
const imageSearch = useImageSearch()
const ai = useAi()

// 挂载主题单例（首屏主题已由 index.html 内联脚本设置）
useTheme()

// 开发 Key 必须在路由 watcher 建立前注入，避免首次带 ?q= 打开时先弹 Key 弹窗。
const seededDevKey = seedDevKey()

/**
 * 路由 → 搜索（T5 集成点）：
 * - q 非空：新搜索先重置 AI 会话，再交给 useSearch.run（Key 弹窗、长度校验、
 *   请求取消、同 q 去重都在 run 内部处理，这里不重复包装 requireApiKey）；
 * - q 为空：取消在途搜索、恢复搜索初始状态并重置 AI；
 * - immediate 保证直接打开 `?q=` 链接时自动搜索。
 */
watch(
  query,
  (next) => {
    // 图像页以 ?image= 为准：清空可能残留的网页搜索状态，绝不调用 searchWeb
    if (isImageMode.value) {
      cancelSearch()
      void runSearch('')
      ai.reset()
      return
    }
    if (next) {
      ai.reset()
      void runSearch(next)
      return
    }
    cancelSearch()
    void runSearch('')
    ai.reset()
  },
  { immediate: true },
)

/**
 * 路由 → 图像搜索：
 * - 离开图像页：重置全部图像状态；
 * - 带 imageUrl：发起图搜图（URL 形式，可带辅助文本）；
 * - 仅带文本 query：发起文搜图；
 * - 空 query（图像首页）：不动作，保留本地上传图片后的会话状态。
 */
watch(
  [isImageMode, imageQuery, imageUrl],
  ([imageMode, nextImageQuery, nextImageUrl]) => {
    if (!imageMode) {
      imageSearch.reset()
      return
    }
    if (nextImageUrl) {
      void imageSearch.runByUrl(nextImageUrl, nextImageQuery ?? '')
      return
    }
    if (nextImageQuery) {
      void imageSearch.runText(nextImageQuery)
    }
  },
  { immediate: true },
)

/**
 * 搜索完成 → 自动 AI 摘要（T5 集成点）：
 * - 仅当“非加载中 + 已搜索 + 有结果 + AI 模式开启”时调用 summarize；
 * - summarize 内部按 query + results 指纹复用已有摘要，重复调用不重复计费；
 * - 图像模式或 AI 模式关闭时中止在途请求且不发起摘要，图像页不使用 AI。
 */
watch(
  [searchLoading, searchResults, () => settings.aiMode, isImageMode],
  ([isLoading, currentResults, aiEnabled, imageMode]) => {
    if (imageMode || !aiEnabled) {
      ai.abort()
      return
    }
    if (isLoading || !searched.value || currentResults.length === 0) return
    // 缺少 Key 等原因导致 run 未真正执行时，结果可能仍属于上一个 query；
    // 只有当前结果与地址栏 query 一致才允许自动摘要，避免给旧结果生成摘要。
    if (searchQuery.value !== query.value) return
    ai.summarize()
  },
)

/**
 * 浏览器历史回到空图像路由（?image=）时，图像 watcher 按“保留上传状态”的约定不动作。
 * 但 popstate 表示回到图像首页，若不在这里同步清空，旧结果会继续显示而顶部搜索框已空。
 * 只在 popstate 路径处理：上传流程中的 navigateImage('') + runByImage 不经过这里。
 */
function handlePopstate(): void {
  syncFromLocation()
  if (isImageMode.value && !(imageQuery.value ?? '').trim() && !imageUrl.value.trim()) {
    imageSearch.reset()
  }
}

onMounted(() => {
  window.addEventListener('popstate', handlePopstate)
  if (seededDevKey) {
    showToast('已从 .env 注入开发环境 API Key')
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('popstate', handlePopstate)
})
</script>

<template>
  <div class="app-shell">
    <TopBar />

    <main class="app-main">
      <ImageView v-if="isImageMode" />
      <ResultsView v-else-if="query" />
      <HomeView v-else />
    </main>

    <FooterDisclaimer />

    <SettingsPanel v-if="settingsPanelRequested" />
    <ApiKeyModal />
    <ErrorModal />
    <ToastHost />
  </div>
</template>
