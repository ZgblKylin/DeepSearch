<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import Icon from '@/components/ui/Icon.vue'
import LoadingDots from '@/components/ui/LoadingDots.vue'
import { useImageSearch } from '@/composables/useImageSearch'
import { formatElapsed, formatNumber } from '@/lib/format'

/**
 * 图像结果顶部状态条：加载 / 等 Key / 失败 / 条数与耗时，以及当前查询来源。
 *
 * 图像接口按相关度返回结果，这里不提供排序按钮。状态区域使用 aria-live，
 * 骨架与加载文案都由本组件承担，其余结果组件保持纯展示。
 */
const { results, loading, error, elapsedMs, searched, awaitingKey, source } = useImageSearch()

const elapsedText = computed(() =>
  elapsedMs.value > 0 ? `耗时 ${formatElapsed(elapsedMs.value)}` : '',
)
const previewFailed = ref(false)
// 新一次搜索一定会替换 source 对象；以此为边界重置预览失败状态，避免旧图失败状态影响新来源
watch(source, () => {
  previewFailed.value = false
})
const previewUrl = computed(() => {
  if (previewFailed.value) return ''
  return source.value?.previewUrl ?? ''
})
</script>

<template>
  <div class="image-results-header">
    <div class="image-results-header__status" aria-live="polite">
      <template v-if="loading">
        <LoadingDots label="正在搜图" size="sm" />
        <span>正在搜图…</span>
      </template>
      <template v-else-if="awaitingKey">
        <Icon class="image-results-header__key-icon" name="key" :size="15" />
        <span class="image-results-header__key">需要配置 API Key</span>
      </template>
      <template v-else-if="error">
        <Icon class="image-results-header__error-icon" name="alert-circle" :size="15" />
        <span class="image-results-header__error">搜图失败</span>
      </template>
      <template v-else-if="searched">
        <span>找到 {{ formatNumber(results.length) }} 张图片</span>
        <template v-if="elapsedText">
          <span class="image-results-header__dot" aria-hidden="true">·</span>
          <span>{{ elapsedText }}</span>
        </template>
      </template>
      <span v-else class="image-results-header__muted">等待搜图…</span>
    </div>

    <div v-if="source" class="image-results-header__source">
      <template v-if="source.kind === 'text'">
        <span class="image-results-header__kind">
          <Icon name="image" :size="14" />
          <span>文搜图</span>
        </span>
        <span class="image-results-header__query" :title="source.query">{{ source.query }}</span>
      </template>
      <template v-else>
        <img
          v-if="previewUrl"
          class="image-results-header__preview"
          :src="previewUrl"
          alt=""
          width="24"
          height="24"
          loading="lazy"
          decoding="async"
          referrerpolicy="no-referrer"
          @error="previewFailed = true"
        />
        <span
          v-else
          class="image-results-header__preview image-results-header__preview--fallback"
          aria-hidden="true"
        >
          <Icon name="image" :size="15" />
        </span>
        <span class="image-results-header__kind"><span>以图搜图</span></span>
        <span v-if="source.query" class="image-results-header__query" :title="source.query">
          · {{ source.query }}
        </span>
      </template>
    </div>
  </div>
</template>

<style scoped>
.image-results-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2) var(--space-4);
  padding-bottom: var(--space-4);
}

.image-results-header__status {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  color: var(--text-secondary);
  font-size: var(--text-sm);
}

.image-results-header__dot {
  color: var(--text-muted);
}

.image-results-header__error,
.image-results-header__error-icon {
  color: var(--danger);
}

.image-results-header__key,
.image-results-header__key-icon {
  color: var(--brand);
}

.image-results-header__muted {
  color: var(--text-muted);
}

.image-results-header__source {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  max-width: 100%;
  padding: 3px 12px 3px 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--surface);
  color: var(--text-secondary);
  font-size: var(--text-xs);
  line-height: 1.5;
}

.image-results-header__kind {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 4px;
  color: var(--text-secondary);
  font-weight: 600;
}

.image-results-header__kind .icon {
  color: var(--brand);
}

.image-results-header__query {
  min-width: 0;
  overflow: hidden;
  color: var(--text-muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.image-results-header__preview {
  flex: none;
  width: 24px;
  height: 24px;
  border-radius: var(--radius-xs);
  background: var(--bg-inset);
  object-fit: cover;
}

.image-results-header__preview--fallback {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
}
</style>
