<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'

import BaseModal from '@/components/ui/BaseModal.vue'
import Icon from '@/components/ui/Icon.vue'
import { formatDate } from '@/lib/format'
import { isHttpUrl } from '@/lib/imageSearch'
import type { ImageSearchResult } from '@/types'

/**
 * 图像灯箱：基于 BaseModal 的大图预览、来源信息与上一张/下一张切换。
 *
 * 大图候选优先 image.url，其次 thumbnail_url，最后 originurl；加载失败逐级回退。
 * 只有打开期间才在 document 上监听左右方向键，输入框内按键不劫持。
 * 关闭沿用 BaseModal 的 Esc / 遮罩 / 关闭按钮；父组件保持本组件挂载并置 open=false，
 * 使 BaseModal 能把焦点归还给打开大图前聚焦的卡片。
 */
const props = withDefaults(
  defineProps<{
    open?: boolean
    results?: ImageSearchResult[]
    index?: number
  }>(),
  { open: false, results: () => [], index: 0 },
)

const emit = defineEmits<{
  close: []
  'update:index': [value: number]
}>()

const current = computed<ImageSearchResult | null>(() => props.results[props.index] ?? null)
const total = computed(() => props.results.length)
const hasMultiple = computed(() => total.value > 1)

/** 灯箱大图候选：与卡片缩略图不同，优先使用完整图片地址 */
const candidates = computed<string[]>(() => {
  const image = current.value?.image
  if (!image) return []
  const ordered: string[] = []
  for (const raw of [image.url, image.thumbnail_url, image.originurl]) {
    if (typeof raw !== 'string') continue
    const value = raw.trim()
    if (value && isHttpUrl(value) && !ordered.includes(value)) ordered.push(value)
  }
  return ordered
})
const candidateIndex = ref(0)
const imageSrc = computed(() => candidates.value[candidateIndex.value] ?? '')
watch(candidates, () => {
  candidateIndex.value = 0
})

function handleImageError(): void {
  candidateIndex.value += 1
}

const title = computed(() => current.value?.title.trim() || '图片预览')
const altText = computed(() => current.value?.image.image_alt.trim() || '')
const alt = computed(() => altText.value || title.value)
const host = computed(() => {
  const raw = current.value?.url ?? ''
  try {
    return new URL(raw).hostname.replace(/^www\./iu, '')
  } catch {
    return ''
  }
})
const siteName = computed(() => current.value?.site_name.trim() || host.value)
const snippet = computed(() => current.value?.snippet.trim() || current.value?.summary.trim() || '')
const dateText = computed(() => formatDate(current.value?.date))
const sourceUrl = computed(() => {
  const raw = current.value?.url.trim() ?? ''
  return isHttpUrl(raw) ? raw : ''
})
const originUrl = computed(() => {
  const raw = current.value?.image.originurl.trim() ?? ''
  return isHttpUrl(raw) ? raw : ''
})

function step(delta: number): void {
  const count = props.results.length
  if (count <= 1) return
  // 循环切换：与按钮在首尾处的行为保持一致
  const next = (props.index + delta + count) % count
  emit('update:index', next)
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT'
}

function handleKeydown(event: KeyboardEvent): void {
  if (!props.open || event.defaultPrevented) return
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  if (event.altKey || event.ctrlKey || event.metaKey) return
  if (isEditableTarget(event.target)) return
  if (props.results.length <= 1) return
  event.preventDefault()
  step(event.key === 'ArrowRight' ? 1 : -1)
}

watch(
  () => props.open,
  (isOpen) => {
    if (typeof document === 'undefined') return
    document.removeEventListener('keydown', handleKeydown)
    if (isOpen) document.addEventListener('keydown', handleKeydown)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (typeof document !== 'undefined') document.removeEventListener('keydown', handleKeydown)
})
</script>

<template>
  <BaseModal
    :open="props.open && Boolean(current)"
    :title="title"
    size="lg"
    @close="emit('close')"
  >
    <div v-if="current" class="lightbox">
      <div class="lightbox__toolbar">
        <span class="lightbox__counter" aria-live="polite">
          {{ props.index + 1 }} / {{ total }}
        </span>
        <div v-if="hasMultiple" class="lightbox__nav" role="group" aria-label="切换图片">
          <button
            type="button"
            class="btn btn--outline btn--sm lightbox__nav-btn"
            aria-label="上一张图片"
            title="上一张（←）"
            @click="step(-1)"
          >
            <Icon name="chevron-left" :size="16" />
          </button>
          <button
            type="button"
            class="btn btn--outline btn--sm lightbox__nav-btn"
            aria-label="下一张图片"
            title="下一张（→）"
            @click="step(1)"
          >
            <Icon name="chevron-right" :size="16" />
          </button>
        </div>
      </div>

      <div class="lightbox__stage">
        <img
          v-if="imageSrc"
          :key="imageSrc"
          class="lightbox__image"
          :src="imageSrc"
          :alt="alt"
          decoding="async"
          referrerpolicy="no-referrer"
          @error="handleImageError"
        />
        <div v-else class="lightbox__fallback">
          <Icon name="image" :size="30" />
          <span>图片暂不可用</span>
          <span class="lightbox__fallback-hint">所有图片地址均加载失败，你仍可访问来源页面</span>
        </div>
      </div>

      <div v-if="siteName || dateText" class="lightbox__meta">
        <span v-if="siteName" class="lightbox__site">{{ siteName }}</span>
        <time v-if="dateText" class="lightbox__date" :datetime="dateText">
          <Icon name="clock" :size="12" />
          {{ dateText }}
        </time>
      </div>

      <p v-if="altText" class="lightbox__alt">{{ altText }}</p>
      <p v-if="snippet" class="lightbox__snippet">{{ snippet }}</p>

      <div v-if="sourceUrl || originUrl" class="lightbox__actions">
        <a
          v-if="sourceUrl"
          class="btn btn--primary btn--sm"
          :href="sourceUrl"
          target="_blank"
          rel="noopener noreferrer"
        >
          访问来源页面
          <Icon name="external-link" :size="14" />
        </a>
        <a
          v-if="originUrl"
          class="btn btn--outline btn--sm"
          :href="originUrl"
          target="_blank"
          rel="noopener noreferrer"
        >
          查看原图
          <Icon name="external-link" :size="14" />
        </a>
      </div>
    </div>
  </BaseModal>
</template>

<style scoped>
.lightbox__toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
}

.lightbox__counter {
  color: var(--text-muted);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  white-space: nowrap;
}

.lightbox__nav {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
}

.lightbox__nav-btn {
  padding-inline: 10px;
}

.lightbox__stage {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  aspect-ratio: 4 / 3;
  max-height: 54vh;
  overflow: hidden;
  border-radius: var(--radius-md);
  background: var(--bg-inset);
}

.lightbox__image {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.lightbox__fallback {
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
  font-size: var(--text-sm);
  text-align: center;
}

.lightbox__fallback-hint {
  color: var(--text-muted);
  font-size: var(--text-xs);
}

.lightbox__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-3);
  margin-top: var(--space-3);
  color: var(--text-muted);
  font-size: var(--text-xs);
}

.lightbox__site {
  color: var(--text-secondary);
  font-weight: 600;
}

.lightbox__date {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.lightbox__alt {
  margin-top: var(--space-2);
  color: var(--text-secondary);
  font-size: var(--text-sm);
  overflow-wrap: anywhere;
}

.lightbox__snippet {
  margin-top: var(--space-2);
  color: var(--text-secondary);
  font-size: var(--text-sm);
  line-height: 1.7;
  overflow-wrap: anywhere;
}

.lightbox__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-4);
}
</style>
