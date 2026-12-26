<script setup lang="ts">
import { onBeforeUnmount } from 'vue'

import ImageEmptyState from '@/components/image/ImageEmptyState.vue'
import ImageResultsGrid from '@/components/image/ImageResultsGrid.vue'
import ImageResultsHeader from '@/components/image/ImageResultsHeader.vue'
import ImageResultsSkeleton from '@/components/image/ImageResultsSkeleton.vue'
import ImageSearchBar from '@/components/image/ImageSearchBar.vue'
import ImageToImageDialog from '@/components/image/ImageToImageDialog.vue'
import type { ImageToImagePayload } from '@/components/image/ImageToImageDialog.vue'
import ErrorState from '@/components/results/ErrorState.vue'
import KeyRequiredState from '@/components/results/KeyRequiredState.vue'
import SearchModeTabs from '@/components/search/SearchModeTabs.vue'
import Icon from '@/components/ui/Icon.vue'
import WhaleLogo from '@/components/ui/WhaleLogo.vue'
import { useImageSearch } from '@/composables/useImageSearch'
import { useImageVisualSearch } from '@/composables/useImageVisualSearch'
import { useQueryRoute } from '@/composables/useQueryRoute'
import { addImageSearchHistory } from '@/lib/imageSearchHistory'
import { useUi } from '@/stores/ui'

/**
 * 图像搜索页：没有会话时展示图像首页 hero，发起过搜索或等待 Key / 出错后展示结果区域。
 *
 * 路由到搜索的编排由 App 统一负责；本视图只负责渲染、把弹窗输入交给
 * useImageSearch，以及在缺 Key 时重新打开 Key 弹窗。页面不接入任何 AI 功能。
 */
const {
  hasSession,
  results,
  loading,
  error,
  searched,
  awaitingKey,
  source,
  runByUrl,
  runByImage,
  retry,
} = useImageSearch()
const { imageQuery, imageUrl, navigateImage } = useQueryRoute()
const { open: visualOpen, openDialog, closeDialog } = useImageVisualSearch()
const { openApiKeyModal } = useUi()

onBeforeUnmount(() => {
  // 弹窗状态是跨页面单例：离开图像页时关闭，避免下次进入自动弹出
  closeDialog()
})

function configureKey(): void {
  openApiKeyModal(() => {
    void retry()
  })
}

function handleDialogSubmit(payload: ImageToImagePayload): void {
  const query = payload.query.trim()
  if (query) addImageSearchHistory(query)

  if (payload.mode === 'url') {
    const url = payload.url.trim()
    if (imageQuery.value === query && imageUrl.value === url) {
      // 地址栏已经指向同一张图片：直接强制刷新，避免无意义的 pushState
      void runByUrl(url, query, { force: true })
    } else {
      navigateImage(query, url)
    }
    closeDialog()
    return
  }

  // 上传图片与辅助文本都不进入 URL；先让地址栏回到 ?image=，
  // 再直接发起上传请求。App watcher 对空查询不动作，不会覆盖这次结果。
  // 用户通过弹窗显式提交一律强制请求：同一图片与辅助文本再次提交要刷新，
  // 失败后用相同输入再次提交也要重试，不能被同来源去重直接短路。
  if ((imageQuery.value ?? '') !== '' || imageUrl.value !== '') {
    navigateImage('')
  }
  void runByImage(
    {
      base64: payload.file.base64,
      dataUrl: payload.file.dataUrl,
      fileName: payload.file.fileName,
    },
    query,
    { force: true },
  )
  closeDialog()
}
</script>

<template>
  <section class="image-view">
    <div v-if="!hasSession" class="image-home">
      <div class="image-home__hero">
        <div class="image-home__brand">
          <WhaleLogo :size="56" title="图像搜索" />
          <h1 class="image-home__title">图像搜索</h1>
        </div>

        <SearchModeTabs class="image-home__modes" active="image" />

        <p class="image-home__tagline">
          描述你想要的画面，或上传一张图片，找到来自公开网页的相似图片。
        </p>

        <div class="image-home__search">
          <ImageSearchBar />
        </div>

        <div class="image-home__visual">
          <button
            type="button"
            class="btn btn--outline image-home__visual-btn"
            @click="openDialog"
          >
            <Icon name="camera" :size="17" />
            上传图片，以图搜图
          </button>
        </div>

        <p class="image-home__hint">
          支持上传图片、图片链接与剪贴板粘贴 · 图片结果来自公开网页
        </p>
      </div>
    </div>

    <div v-else class="image-results container">
      <h1 class="visually-hidden">图像搜索结果</h1>
      <ImageResultsHeader />

      <section class="image-results__body" :aria-busy="loading || undefined">
        <ImageResultsSkeleton v-if="loading" />
        <KeyRequiredState
          v-else-if="awaitingKey"
          @configure="configureKey"
          @retry="retry"
        />
        <ErrorState
          v-else-if="error"
          :error="error"
          title="图片搜索失败"
          @retry="retry"
        />
        <ImageResultsGrid v-else-if="results.length > 0" :results="results" />
        <ImageEmptyState v-else-if="searched" :source="source" />
        <!-- 尚未得到第一份结果（等待 App watcher 触发）：保持骨架，避免空态闪烁 -->
        <ImageResultsSkeleton v-else />
      </section>
    </div>

    <ImageToImageDialog v-model:open="visualOpen" @submit="handleDialogSubmit" />
  </section>
</template>

<style scoped>
.image-home {
  display: flex;
  justify-content: center;
  padding: clamp(48px, 10vh, 128px) var(--space-4) var(--space-16);
}

.image-home__hero {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 100%;
  max-width: var(--hero-max);
  text-align: center;
}

.image-home__brand {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-bottom: var(--space-4);
}

.image-home__title {
  font-size: clamp(30px, 6vw, 44px);
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.1;
}

.image-home__modes {
  margin-bottom: var(--space-4);
}

.image-home__tagline {
  margin-bottom: var(--space-8);
  color: var(--text-secondary);
  font-size: var(--text-lg);
}

.image-home__search {
  width: 100%;
}

.image-home__visual {
  margin-top: var(--space-4);
}

.image-home__visual-btn {
  padding: 8px 20px;
}

.image-home__visual-btn .icon {
  color: var(--brand);
}

.image-home__hint {
  margin-top: var(--space-4);
  color: var(--text-muted);
  font-size: var(--text-xs);
}

.image-results {
  padding-top: var(--space-6);
  padding-bottom: var(--space-12);
}

.image-results__body {
  min-width: 0;
}

@media (max-width: 768px) {
  .image-home {
    padding-top: var(--space-10);
  }

  .image-home__tagline {
    font-size: var(--text-base);
  }

  .image-results {
    padding-top: var(--space-4);
  }
}

@media (max-width: 480px) {
  .image-home {
    padding-top: var(--space-8);
    padding-inline: var(--space-3);
  }

  .image-home__brand {
    margin-bottom: var(--space-3);
  }

  .image-home__tagline {
    margin-bottom: var(--space-6);
  }
}
</style>
