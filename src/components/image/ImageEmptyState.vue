<script setup lang="ts">
import { computed } from 'vue'

import Icon from '@/components/ui/Icon.vue'

/**
 * 图像搜索空结果：按来源区分文搜图与图搜图的文案，只给出调整建议，不提供
 * “清除筛选”之类不存在的操作。
 */
const props = withDefaults(
  defineProps<{
    source?: { kind: 'text' | 'url' | 'file'; query: string } | null
    /** 未提供 source 时用于回显的文本查询 */
    query?: string
  }>(),
  { source: null, query: '' },
)

const isText = computed(() => props.source?.kind === 'text' || (!props.source && Boolean(props.query)))
const title = computed(() => {
  if (isText.value) {
    const query = props.source?.kind === 'text' ? props.source.query : props.query
    return `没有与「${query}」匹配的图片`
  }
  if (props.source) return '没有找到相似的图片'
  return '没有找到相关图片'
})
const hint = computed(() =>
  isText.value
    ? '试试更换关键词、把描述写得更具体，或换一张图片搜索。'
    : '试试补充更具体的文字描述，或换一张图片后重新搜索。',
)
</script>

<template>
  <div class="image-empty">
    <span class="image-empty__icon" aria-hidden="true">
      <Icon name="images" :size="26" />
    </span>
    <h2 class="image-empty__title">{{ title }}</h2>
    <p class="image-empty__hint">{{ hint }}</p>
  </div>
</template>

<style scoped>
.image-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-16) var(--space-4);
  text-align: center;
}

.image-empty__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 56px;
  height: 56px;
  margin-bottom: var(--space-2);
  border-radius: 50%;
  background: var(--bg-inset);
  color: var(--text-muted);
}

.image-empty__title {
  max-width: 100%;
  font-size: var(--text-lg);
  font-weight: 700;
  overflow-wrap: anywhere;
}

.image-empty__hint {
  max-width: 460px;
  color: var(--text-muted);
  font-size: var(--text-sm);
}
</style>
