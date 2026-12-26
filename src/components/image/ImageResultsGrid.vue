<script setup lang="ts">
import { computed, ref, watch } from 'vue'

import ImageLightbox from '@/components/image/ImageLightbox.vue'
import ImageResultCard from '@/components/image/ImageResultCard.vue'
import type { ImageSearchResult } from '@/types'

/**
 * 图像结果网格：响应式列数 + 灯箱选中项管理。
 *
 * 结果数组被替换且当前选中下标越界时关闭灯箱，避免指向不存在的结果；
 * 灯箱始终保持挂载，只用 open 控制显隐：这样关闭时 BaseModal 才能观察到
 * true→false 并归还焦点。selectedIndex 为 null 时以 0 作为占位下标，此时
 * open=false，不挂载方向键监听。卡片本身只发出 open，不持有跨卡片状态。
 */
const props = defineProps<{ results: ImageSearchResult[] }>()

const selectedIndex = ref<number | null>(null)
const selectedResult = computed(() =>
  selectedIndex.value === null ? null : (props.results[selectedIndex.value] ?? null),
)

watch(
  () => [props.results, props.results.length] as const,
  () => {
    if (selectedIndex.value !== null && !props.results[selectedIndex.value]) {
      selectedIndex.value = null
    }
  },
)

function openAt(index: number): void {
  selectedIndex.value = index
}

function closeLightbox(): void {
  selectedIndex.value = null
}
</script>

<template>
  <div class="image-results-grid">
    <ol class="image-results-grid__list">
      <li
        v-for="(result, index) in props.results"
        :key="`${result.url}-${index}`"
        class="image-results-grid__item"
      >
        <ImageResultCard :result="result" @open="openAt(index)" />
      </li>
    </ol>

    <ImageLightbox
      :open="selectedIndex !== null && Boolean(selectedResult)"
      :results="props.results"
      :index="selectedIndex ?? 0"
      @update:index="selectedIndex = $event"
      @close="closeLightbox"
    />
  </div>
</template>

<style scoped>
.image-results-grid {
  min-width: 0;
}

.image-results-grid__list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: var(--space-4);
}

.image-results-grid__item {
  min-width: 0;
}

@media (max-width: 768px) {
  .image-results-grid__list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-3);
  }
}

@media (max-width: 480px) {
  .image-results-grid__list {
    gap: var(--space-2);
  }
}
</style>
