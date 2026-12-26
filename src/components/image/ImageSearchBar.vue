<script setup lang="ts">
import { computed, onMounted, ref, useId, watch } from 'vue'

import Icon from '@/components/ui/Icon.vue'
import { useImageSearch } from '@/composables/useImageSearch'
import { useImageVisualSearch } from '@/composables/useImageVisualSearch'
import { useQueryRoute } from '@/composables/useQueryRoute'
import { IMAGE_QUERY_MAX_LENGTH, validateImageQuery } from '@/lib/imageSearch'
import { addImageSearchHistory, readImageSearchHistory } from '@/lib/imageSearchHistory'

/**
 * 图像搜索输入框：文搜图提交 + 历史 datalist + 以图搜图入口。
 *
 * 首页 hero 与图像结果页顶栏共用，仅靠 `compact` 区分尺寸；弹窗由 ImageView 统一渲染，
 * 这里的相机按钮只负责打开单例状态。组件不包含 AI 开关、AI 摘要或外部引擎入口。
 */
const props = withDefaults(defineProps<{ compact?: boolean }>(), { compact: false })

const route = useQueryRoute()
const imageSearch = useImageSearch()
const { openDialog } = useImageVisualSearch()

const inputRef = ref<HTMLInputElement | null>(null)
const value = ref(route.imageQuery.value ?? '')
/** 首页与顶栏共用组件，但不会同时渲染；useId 仍保证每个实例的 list/hint id 唯一 */
const historyListId = `image-search-history-${useId()}`
const hintId = `image-search-hint-${useId()}`
const history = ref<string[]>([])
const submitHint = ref('')

const validation = computed(() => validateImageQuery(value.value, true))
const overLimit = computed(() => validation.value.length > IMAGE_QUERY_MAX_LENGTH)
const invalid = computed(() => overLimit.value || submitHint.value.length > 0)
const hintMessage = computed(() => (overLimit.value ? validation.value.message : submitHint.value))

watch(route.imageQuery, (next) => {
  value.value = next ?? ''
  submitHint.value = ''
})

watch(value, () => {
  if (submitHint.value) submitHint.value = ''
})

function focusInput(): void {
  inputRef.value?.focus()
}

function clearInput(): void {
  value.value = ''
  submitHint.value = ''
  focusInput()
}

function submit(): void {
  const result = validateImageQuery(value.value, true)
  if (!result.valid) {
    // 空查询与超长查询都留在本组件内提示，不发起请求也不进入全局错误弹窗
    submitHint.value = result.message
    return
  }
  const next = value.value.trim()
  submitHint.value = ''
  history.value = addImageSearchHistory(next)
  const sameTextResult = route.imageQuery.value === next && !route.imageUrl.value
  inputRef.value?.blur()
  if (sameTextResult) {
    // 查询串未变化不会触发 App 的路由 watcher，同词重复提交在这里强制刷新
    void imageSearch.runText(next, { force: true })
    return
  }
  route.navigateImage(next)
}

onMounted(() => {
  history.value = readImageSearchHistory()
})
</script>

<template>
  <div class="image-search-bar" :class="{ 'image-search-bar--compact': props.compact }">
    <form class="image-search-bar__form" role="search" aria-label="图像搜索" @submit.prevent="submit">
      <div
        class="image-search-bar__field"
        :class="{ 'image-search-bar__field--invalid': invalid }"
      >
        <span class="image-search-bar__icon" aria-hidden="true">
          <Icon name="image" :size="19" />
        </span>

        <input
          ref="inputRef"
          v-model="value"
          class="image-search-bar__input"
          type="search"
          name="image"
          placeholder="描述你想要的图片…"
          aria-label="描述你想要的图片"
          :aria-invalid="invalid || undefined"
          :aria-describedby="hintMessage ? hintId : undefined"
          :list="historyListId"
          autocomplete="on"
          autocapitalize="off"
          spellcheck="false"
          enterkeyhint="search"
        />

        <button
          v-if="value"
          type="button"
          class="image-search-bar__clear"
          aria-label="清空输入"
          title="清空"
          @click="clearInput"
        >
          <Icon name="close" :size="15" />
        </button>

        <button
          type="button"
          class="image-search-bar__visual"
          aria-label="以图搜图"
          title="以图搜图"
          @click="openDialog"
        >
          <Icon name="camera" :size="19" />
        </button>

        <button type="submit" class="btn btn--primary image-search-bar__submit">搜图</button>
      </div>
    </form>

    <datalist :id="historyListId">
      <option v-for="item in history" :key="item" :value="item"></option>
    </datalist>

    <p v-if="hintMessage" :id="hintId" class="image-search-bar__hint" role="status">
      {{ hintMessage }}
    </p>
  </div>
</template>

<style scoped>
.image-search-bar {
  position: relative;
  width: 100%;
}

.image-search-bar--compact {
  max-width: var(--hero-max);
  margin-inline: auto;
}

.image-search-bar__form {
  width: 100%;
}

.image-search-bar__field {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  height: 52px;
  padding: 0 6px 0 var(--space-4);
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  transition:
    border-color var(--transition-fast),
    box-shadow var(--transition-fast);
}

.image-search-bar--compact .image-search-bar__field {
  height: 46px;
}

.image-search-bar__field:focus-within {
  border-color: var(--brand);
  box-shadow: 0 0 0 4px var(--brand-soft);
}

.image-search-bar__field--invalid,
.image-search-bar__field--invalid:focus-within {
  border-color: var(--danger);
  box-shadow: 0 0 0 4px var(--danger-soft);
}

.image-search-bar__icon {
  display: inline-flex;
  flex: none;
  color: var(--text-muted);
}

.image-search-bar__input {
  flex: 1 1 auto;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: none;
  outline: none;
  background: transparent;
  color: var(--text);
  font-size: var(--text-base);
}

.image-search-bar__input::placeholder {
  color: var(--text-muted);
}

.image-search-bar__input::-webkit-search-cancel-button,
.image-search-bar__input::-webkit-search-decoration {
  display: none;
}

.image-search-bar__clear {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  color: var(--text-muted);
  transition:
    background-color var(--transition-fast),
    color var(--transition-fast);
}

.image-search-bar__clear:hover {
  background: var(--surface-hover);
  color: var(--text);
}

.image-search-bar__visual {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  color: var(--text-secondary);
  transition:
    background-color var(--transition-fast),
    color var(--transition-fast);
}

.image-search-bar__visual:hover {
  background: var(--brand-soft);
  color: var(--brand);
}

.image-search-bar--compact .image-search-bar__visual {
  width: 34px;
  height: 34px;
}

.image-search-bar__submit {
  flex: none;
  height: 40px;
  padding-inline: 20px;
}

.image-search-bar--compact .image-search-bar__submit {
  height: 36px;
  padding-inline: 18px;
}

.image-search-bar__hint {
  margin-top: var(--space-2);
  padding-inline: var(--space-2);
  color: var(--danger);
  font-size: var(--text-xs);
  line-height: 1.5;
  text-align: left;
}

@media (max-width: 768px) {
  .image-search-bar__field {
    height: 48px;
    padding-left: var(--space-3);
    gap: var(--space-1);
  }

  .image-search-bar--compact .image-search-bar__field {
    height: 44px;
  }

  .image-search-bar__submit {
    height: 36px;
    padding-inline: 14px;
  }
}

@media (max-width: 480px) {
  .image-search-bar__visual {
    width: 34px;
    height: 34px;
  }
}
</style>
