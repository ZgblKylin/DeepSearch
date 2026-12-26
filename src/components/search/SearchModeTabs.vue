<script setup lang="ts">
import { computed } from 'vue'

import Icon from '@/components/ui/Icon.vue'
import { useQueryRoute } from '@/composables/useQueryRoute'

/**
 * 搜索模式切换（网页搜索 / 图像搜索）：胶囊分段式链接。
 *
 * 链接使用当前 pathname 构造，支持新标签打开；未修饰的普通左键点击改为
 * SPA 导航，避免整页刷新。`active` 由所在页面显式传入，不依赖路由推断，
 * 首页与图像首页可以各自渲染同一组件。
 */
const props = defineProps<{ active: 'web' | 'image' }>()

const route = useQueryRoute()

const webHref = computed(() => (typeof window === 'undefined' ? './' : window.location.pathname))
const imageHref = computed(() => route.imageHref(''))

function isModifiedClick(event: MouseEvent): boolean {
  return event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
}

function goWeb(event: MouseEvent): void {
  if (isModifiedClick(event)) return
  event.preventDefault()
  route.goHome()
}

function goImage(event: MouseEvent): void {
  if (isModifiedClick(event)) return
  event.preventDefault()
  route.navigateImage('')
}
</script>

<template>
  <nav class="search-mode-tabs" aria-label="搜索模式">
    <a
      class="search-mode-tabs__item"
      :class="{ 'search-mode-tabs__item--active': props.active === 'web' }"
      :href="webHref"
      :aria-current="props.active === 'web' ? 'page' : undefined"
      @click="goWeb"
    >
      <Icon name="search" :size="15" />
      <span>网页搜索</span>
    </a>
    <a
      class="search-mode-tabs__item"
      :class="{ 'search-mode-tabs__item--active': props.active === 'image' }"
      :href="imageHref"
      :aria-current="props.active === 'image' ? 'page' : undefined"
      @click="goImage"
    >
      <Icon name="image" :size="15" />
      <span>图像搜索</span>
    </a>
  </nav>
</template>

<style scoped>
.search-mode-tabs {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  max-width: 100%;
  padding: 3px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--bg-inset);
}

.search-mode-tabs__item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 16px;
  border-radius: var(--radius-pill);
  color: var(--text-secondary);
  font-size: var(--text-sm);
  font-weight: 600;
  line-height: 1.5;
  white-space: nowrap;
  transition:
    background-color var(--transition-fast),
    color var(--transition-fast),
    box-shadow var(--transition-fast);
}

.search-mode-tabs__item:hover {
  background: var(--surface-hover);
  color: var(--text);
  text-decoration: none;
}

.search-mode-tabs__item--active,
.search-mode-tabs__item--active:hover {
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--shadow-sm);
}

.search-mode-tabs__item--active :deep(.icon) {
  color: var(--brand);
}

.search-mode-tabs__item:focus-visible {
  outline-offset: 1px;
}

@media (max-width: 480px) {
  .search-mode-tabs {
    width: 100%;
  }

  .search-mode-tabs__item {
    flex: 1 1 0;
    justify-content: center;
    padding-inline: 8px;
  }
}
</style>
