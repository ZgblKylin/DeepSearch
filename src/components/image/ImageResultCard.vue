<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import Icon from '@/components/ui/Icon.vue'
import { imageResultCandidates, isHttpUrl } from '@/lib/imageSearch'
import type { ImageSearchResult } from '@/types'

/**
 * 图像结果卡片：4:3 媒体区（点击打开灯箱）+ 标题 + 始终可见的来源链接。
 *
 * 图片候选按 thumbnail_url → url → originurl 逐级尝试，加载失败时自动切换；
 * 全部失败仍保留来源信息，避免卡片塌陷或出现破图。
 */
const props = defineProps<{ result: ImageSearchResult }>()
const emit = defineEmits<{ open: [] }>()

const candidates = computed(() => imageResultCandidates(props.result.image))
const candidateIndex = ref(0)
const imageSrc = computed(() => candidates.value[candidateIndex.value] ?? '')
const exhausted = computed(() => !imageSrc.value)

watch(
  () => [
    props.result.url,
    props.result.image.url,
    props.result.image.thumbnail_url,
    props.result.image.originurl,
  ],
  () => {
    candidateIndex.value = 0
  },
)

function handleImageError(): void {
  candidateIndex.value += 1
}

const host = computed(() => {
  try {
    return new URL(props.result.url).hostname.replace(/^www\./iu, '')
  } catch {
    return ''
  }
})
const title = computed(() => props.result.title.trim() || host.value || '未命名图片')
const alt = computed(() => props.result.image.image_alt.trim() || title.value)
const siteName = computed(() => props.result.site_name.trim() || host.value)
const sourceUrl = computed(() => (isHttpUrl(props.result.url) ? props.result.url.trim() : ''))
const openLabel = computed(() => `查看大图：${title.value}`)
</script>

<template>
  <article class="image-card">
    <button
      type="button"
      class="image-card__media"
      :aria-label="openLabel"
      @click="emit('open')"
    >
      <img
        v-if="imageSrc"
        :key="imageSrc"
        class="image-card__img"
        :src="imageSrc"
        :alt="alt"
        width="640"
        height="480"
        loading="lazy"
        decoding="async"
        referrerpolicy="no-referrer"
        @error="handleImageError"
      />
      <span v-else class="image-card__fallback">
        <Icon name="image" :size="26" />
        <span>图片暂不可用</span>
      </span>
    </button>

    <div class="image-card__body">
      <h3 class="image-card__title">
        <a
          v-if="sourceUrl"
          :href="sourceUrl"
          target="_blank"
          rel="noopener noreferrer"
          :title="title"
        >
          {{ title }}
        </a>
        <span v-else>{{ title }}</span>
      </h3>

      <a
        v-if="sourceUrl"
        class="image-card__source"
        :href="sourceUrl"
        target="_blank"
        rel="noopener noreferrer"
        :title="`访问来源页面：${sourceUrl}`"
      >
        <span class="image-card__site">{{ siteName }}</span>
        <Icon name="external-link" :size="13" />
        <span class="visually-hidden">（在新标签页打开来源页面）</span>
      </a>
      <span v-else class="image-card__site image-card__site--plain">{{ siteName }}</span>
    </div>
  </article>
</template>

<style scoped>
.image-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface);
  transition:
    border-color var(--transition-fast),
    box-shadow var(--transition-fast);
}

.image-card:hover {
  border-color: var(--border-strong);
  box-shadow: var(--shadow-sm);
}

.image-card__media {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  aspect-ratio: 4 / 3;
  overflow: hidden;
  background: var(--bg-inset);
  cursor: zoom-in;
}

.image-card__img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform var(--transition-slow);
}

.image-card__media:hover .image-card__img {
  transform: scale(1.03);
}

.image-card__fallback {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  width: 100%;
  height: 100%;
  padding: var(--space-4);
  background: linear-gradient(135deg, var(--bg-inset), var(--surface-hover));
  color: var(--text-muted);
  font-size: var(--text-xs);
}

.image-card__body {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-3) var(--space-3) var(--space-2);
}

.image-card__title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font-size: var(--text-sm);
  font-weight: 600;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.image-card__title a {
  color: var(--text);
}

.image-card__title a:hover {
  color: var(--brand);
  text-decoration: none;
}

.image-card__source {
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  gap: 4px;
  max-width: 100%;
  min-width: 0;
  padding: 2px 0;
  color: var(--text-muted);
  font-size: var(--text-xs);
}

.image-card__source:hover {
  color: var(--brand);
  text-decoration: none;
}

.image-card__site {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.image-card__site--plain {
  align-self: flex-start;
  color: var(--text-muted);
  font-size: var(--text-xs);
}
</style>
