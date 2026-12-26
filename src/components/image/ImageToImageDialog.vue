<script lang="ts">
import type { ImageFileReadResult } from '@/lib/imageSearch'

/** 以图搜图提交给父组件的结果：文件模式携带已读取的 data URL 与纯 Base64 */
export type ImageToImagePayload =
  | { mode: 'file'; file: ImageFileReadResult; query: string }
  | { mode: 'url'; url: string; query: string }

/** 弹窗内选择的图片输入方式 */
type ImageToImageMode = 'file' | 'url'
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, useId, watch } from 'vue'

import BaseModal from '@/components/ui/BaseModal.vue'
import Icon from '@/components/ui/Icon.vue'
import {
  IMAGE_ACCEPT_ATTR,
  readImageFileAsDataUrl,
  validateImageFile,
  validateImageQuery,
  validateImageUrl,
} from '@/lib/imageSearch'

/**
 * 以图搜图弹窗：上传（点击 / 拖放 / 剪贴板粘贴）或图片链接，外加可选的辅助文本。
 *
 * 本组件只负责收集输入并发出 `submit`，不调用 API、不读写路由；提交后的关闭与
 * 搜索动作由 ImageView 处理。每次打开都会清空上一次的选择、链接、文本与错误。
 * 图片二进制只保存在内存状态中，不写入 URL 或 localStorage。
 */
const props = withDefaults(defineProps<{ open?: boolean }>(), { open: false })

const emit = defineEmits<{
  'update:open': [value: boolean]
  submit: [payload: ImageToImagePayload]
}>()

const uid = useId()
const fileTabId = `image-file-tab-${uid}`
const urlTabId = `image-url-tab-${uid}`
const filePanelId = `image-file-panel-${uid}`
const urlPanelId = `image-url-panel-${uid}`
const urlInputId = `image-url-input-${uid}`
const urlErrorId = `image-url-error-${uid}`
const queryInputId = `image-query-input-${uid}`
const queryHintId = `image-query-hint-${uid}`

const fileInputRef = ref<HTMLInputElement | null>(null)
const mode = ref<ImageToImageMode>('file')
const fileResult = ref<ImageFileReadResult | null>(null)
const urlInput = ref('')
const query = ref('')
const fileError = ref('')
const urlTouched = ref(false)
const reading = ref(false)
const dragActive = ref(false)
const urlPreviewFailed = ref(false)

/** 读取序号：更换/移除/关闭后，之前未完成的 FileReader 结果作废 */
let readSeq = 0
/** dragenter 进入子元素会连续触发，用计数避免拖拽高亮闪烁 */
let dragDepth = 0

const urlValidation = computed(() => validateImageUrl(urlInput.value))
const urlMessage = computed(() => {
  // 尚未输入时不提前报错；输入了非法内容或失焦后给出提示
  if (!urlTouched.value && !urlInput.value.trim()) return ''
  return urlValidation.value.valid ? '' : urlValidation.value.message
})
const previewHost = computed(() => {
  if (!urlValidation.value.valid) return ''
  try {
    return new URL(urlInput.value.trim()).hostname.replace(/^www\./iu, '')
  } catch {
    return ''
  }
})
const queryValidation = computed(() => validateImageQuery(query.value, false))
const queryMessage = computed(() => (queryValidation.value.valid ? '' : queryValidation.value.message))

const canSubmit = computed(() => {
  if (reading.value || !queryValidation.value.valid) return false
  if (mode.value === 'file') return fileResult.value !== null
  return urlValidation.value.valid
})

watch(urlInput, () => {
  urlPreviewFailed.value = false
})

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return ''
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** 清空选择、链接、文本与错误；关闭后再次打开不会残留上一次的输入 */
function resetLocal(): void {
  readSeq += 1
  dragDepth = 0
  mode.value = 'file'
  fileResult.value = null
  urlInput.value = ''
  query.value = ''
  fileError.value = ''
  urlTouched.value = false
  reading.value = false
  dragActive.value = false
  urlPreviewFailed.value = false
  if (fileInputRef.value) fileInputRef.value.value = ''
}

function requestClose(): void {
  if (props.open) emit('update:open', false)
}

function chooseFile(): void {
  fileInputRef.value?.click()
}

function handleFileChange(event: Event): void {
  const input = event.target as HTMLInputElement | null
  const file = input?.files?.[0] ?? null
  // 清空原生值，便于再次选择同一个文件时仍触发 change
  if (input) input.value = ''
  if (!file) return
  mode.value = 'file'
  void acceptFile(file)
}

function removeFile(): void {
  readSeq += 1
  reading.value = false
  fileResult.value = null
  fileError.value = ''
  if (fileInputRef.value) fileInputRef.value.value = ''
}

async function acceptFile(file: File): Promise<void> {
  const validation = validateImageFile(file)
  const seq = ++readSeq
  fileError.value = ''
  reading.value = false
  if (!validation.valid) {
    fileResult.value = null
    fileError.value = validation.message
    return
  }
  fileResult.value = null
  reading.value = true
  try {
    const result = await readImageFileAsDataUrl(file)
    if (seq !== readSeq || !props.open) return
    fileResult.value = result
  } catch (error) {
    if (seq !== readSeq || !props.open) return
    fileResult.value = null
    fileError.value =
      error instanceof Error && error.message ? error.message : '读取图片失败，请重新选择文件'
  } finally {
    if (seq === readSeq) reading.value = false
  }
}

function handleDragEnter(event: DragEvent): void {
  event.preventDefault()
  dragDepth += 1
  dragActive.value = true
}

function handleDragOver(event: DragEvent): void {
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  dragActive.value = true
}

function handleDragLeave(event: DragEvent): void {
  event.preventDefault()
  dragDepth = Math.max(0, dragDepth - 1)
  if (dragDepth === 0) dragActive.value = false
}

function handleDrop(event: DragEvent): void {
  event.preventDefault()
  dragDepth = 0
  dragActive.value = false
  const file = event.dataTransfer?.files?.[0] ?? null
  if (!file) return
  mode.value = 'file'
  void acceptFile(file)
}

/** 只有剪贴板确实携带图片文件时才接管粘贴，文字粘贴保持原生行为 */
function handlePaste(event: ClipboardEvent): void {
  if (!props.open) return
  const clipboard = event.clipboardData
  if (!clipboard) return
  let file: File | null = null
  for (const item of Array.from(clipboard.items ?? [])) {
    if (item.kind !== 'file' || !item.type.startsWith('image/')) continue
    file = item.getAsFile()
    if (file) break
  }
  if (!file) {
    for (const candidate of Array.from(clipboard.files ?? [])) {
      if (candidate.type.startsWith('image/')) {
        file = candidate
        break
      }
    }
  }
  if (!file) return
  event.preventDefault()
  mode.value = 'file'
  void acceptFile(file)
}

function setMode(next: ImageToImageMode): void {
  mode.value = next
}

/** 页签支持左右方向键切换并同步焦点 */
function handleTabKeydown(event: KeyboardEvent): void {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  const next: ImageToImageMode = mode.value === 'file' ? 'url' : 'file'
  mode.value = next
  const tabs = (event.currentTarget as HTMLElement).parentElement?.querySelectorAll<HTMLButtonElement>(
    '[role="tab"]',
  )
  tabs?.[next === 'file' ? 0 : 1]?.focus()
}

function submit(): void {
  if (!canSubmit.value) return
  const text = query.value.trim()
  if (mode.value === 'url') {
    emit('submit', { mode: 'url', url: urlInput.value.trim(), query: text })
    return
  }
  if (!fileResult.value) return
  emit('submit', { mode: 'file', file: fileResult.value, query: text })
}

watch(
  () => props.open,
  (isOpen) => {
    resetLocal()
    if (typeof window === 'undefined') return
    window.removeEventListener('paste', handlePaste)
    if (isOpen) window.addEventListener('paste', handlePaste)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') window.removeEventListener('paste', handlePaste)
})
</script>

<template>
  <BaseModal
    :open="props.open"
    title="以图搜图"
    subtitle="上传图片或填写图片链接，找到来自公开网页的相似图片"
    size="lg"
    @close="requestClose"
  >
    <div class="visual-dialog">
      <div class="visual-tabs" role="tablist" aria-label="以图搜图方式">
        <button
          :id="fileTabId"
          type="button"
          role="tab"
          class="visual-tabs__tab"
          :class="{ 'visual-tabs__tab--active': mode === 'file' }"
          :aria-selected="mode === 'file'"
          :tabindex="mode === 'file' ? 0 : -1"
          :aria-controls="filePanelId"
          @click="setMode('file')"
          @keydown="handleTabKeydown"
        >
          <Icon name="upload" :size="16" />
          <span>上传图片</span>
        </button>
        <button
          :id="urlTabId"
          type="button"
          role="tab"
          class="visual-tabs__tab"
          :class="{ 'visual-tabs__tab--active': mode === 'url' }"
          :aria-selected="mode === 'url'"
          :tabindex="mode === 'url' ? 0 : -1"
          :aria-controls="urlPanelId"
          @click="setMode('url')"
          @keydown="handleTabKeydown"
        >
          <Icon name="link" :size="16" />
          <span>图片链接</span>
        </button>
      </div>

      <div
        v-if="mode === 'file'"
        :id="filePanelId"
        class="visual-panel"
        role="tabpanel"
        :aria-labelledby="fileTabId"
      >
        <div
          class="visual-upload"
          :class="{ 'visual-upload--active': dragActive }"
          @dragenter="handleDragEnter"
          @dragover.prevent="handleDragOver"
          @dragleave="handleDragLeave"
          @drop="handleDrop"
        >
          <div v-if="fileResult" class="file-preview">
            <img
              class="file-preview__thumb"
              :src="fileResult.dataUrl"
              :alt="`已选择的图片：${fileResult.fileName || '图片预览'}`"
            />
            <div class="file-preview__meta">
              <p class="file-preview__name">{{ fileResult.fileName || '已选择的图片' }}</p>
              <p v-if="formatSize(fileResult.size)" class="file-preview__size">
                {{ formatSize(fileResult.size) }}
              </p>
            </div>
            <div class="file-preview__actions">
              <button type="button" class="btn btn--outline btn--sm" @click="chooseFile">更换</button>
              <button type="button" class="btn btn--ghost btn--sm" @click="removeFile">移除</button>
            </div>
          </div>

          <button v-else type="button" class="visual-upload__zone" @click="chooseFile">
            <span
              class="visual-upload__icon"
              :class="{ 'visual-upload__icon--spin': reading }"
              aria-hidden="true"
            >
              <Icon :name="reading ? 'loader' : 'upload'" :size="24" />
            </span>
            <span class="visual-upload__title">
              {{ reading ? '正在读取图片…' : '点击上传图片，或拖放到此处' }}
            </span>
            <span class="visual-upload__hint">也可以直接粘贴剪贴板中的图片</span>
            <span class="visual-upload__formats">支持 JPEG、PNG、GIF、WebP · 不超过 32 MB</span>
          </button>
        </div>
        <p v-if="fileError" class="visual-field__error" role="alert">{{ fileError }}</p>
      </div>

      <div
        v-else
        :id="urlPanelId"
        class="visual-panel"
        role="tabpanel"
        :aria-labelledby="urlTabId"
      >
        <label class="visual-field__label" :for="urlInputId">图片链接</label>
        <input
          :id="urlInputId"
          v-model="urlInput"
          class="input visual-field__input"
          :class="{ 'visual-field__input--invalid': Boolean(urlMessage) }"
          type="url"
          inputmode="url"
          placeholder="https://example.com/image.jpg"
          autocomplete="off"
          spellcheck="false"
          :aria-invalid="urlMessage ? true : undefined"
          :aria-describedby="urlMessage ? urlErrorId : undefined"
          @blur="urlTouched = true"
        />
        <p v-if="urlMessage" :id="urlErrorId" class="visual-field__error" role="alert">
          {{ urlMessage }}
        </p>

        <div class="visual-url-preview">
          <template v-if="urlValidation.valid">
            <template v-if="!urlPreviewFailed">
              <img
                class="visual-url-preview__img"
                :src="urlInput.trim()"
                alt="图片链接预览"
                loading="lazy"
                decoding="async"
                referrerpolicy="no-referrer"
                @error="urlPreviewFailed = true"
              />
              <div class="visual-url-preview__meta">
                <span class="visual-url-preview__label">图片预览</span>
                <span class="visual-url-preview__host">{{ previewHost }}</span>
              </div>
            </template>
            <div v-else class="visual-url-preview__fallback">
              <Icon name="image" :size="22" />
              <span>无法加载预览，仍可提交链接</span>
            </div>
          </template>
          <div v-else class="visual-url-preview__placeholder">
            <Icon name="image" :size="22" />
            <span>输入有效的图片链接后在这里预览</span>
          </div>
        </div>
      </div>

      <div class="visual-query">
        <label class="visual-field__label" :for="queryInputId">补充文字描述（可选）</label>
        <input
          :id="queryInputId"
          v-model="query"
          class="input visual-field__input"
          :class="{ 'visual-field__input--invalid': Boolean(queryMessage) }"
          type="text"
          placeholder="补充文字描述（可选），例如：同款海报"
          autocomplete="off"
          :aria-invalid="queryMessage ? true : undefined"
          :aria-describedby="queryMessage ? queryHintId : undefined"
        />
        <p v-if="queryMessage" :id="queryHintId" class="visual-field__error" role="status">
          {{ queryMessage }}
        </p>
      </div>

      <input
        ref="fileInputRef"
        class="visual-file-input"
        type="file"
        name="image-file"
        :accept="IMAGE_ACCEPT_ATTR"
        tabindex="-1"
        aria-hidden="true"
        @change="handleFileChange"
      />
    </div>

    <template #footer>
      <button type="button" class="btn btn--ghost" @click="requestClose">取消</button>
      <button type="button" class="btn btn--primary" :disabled="!canSubmit" @click="submit">
        <Icon name="search" :size="15" />
        开始搜图
      </button>
    </template>
  </BaseModal>
</template>

<style scoped>
.visual-tabs {
  display: inline-flex;
  gap: 2px;
  max-width: 100%;
  margin-bottom: var(--space-5);
  padding: 3px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--bg-inset);
}

.visual-tabs__tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 16px;
  border-radius: var(--radius-pill);
  color: var(--text-secondary);
  font-size: var(--text-sm);
  font-weight: 600;
  white-space: nowrap;
  transition:
    background-color var(--transition-fast),
    color var(--transition-fast),
    box-shadow var(--transition-fast);
}

.visual-tabs__tab:hover {
  background: var(--surface-hover);
  color: var(--text);
}

.visual-tabs__tab--active {
  background: var(--surface);
  color: var(--brand);
  box-shadow: var(--shadow-sm);
}

.visual-panel {
  min-width: 0;
}

.visual-upload {
  border-radius: var(--radius-md);
  transition: outline-color var(--transition-fast);
}

.visual-upload--active {
  outline: 2px dashed var(--brand);
  outline-offset: 2px;
}

.visual-upload__zone {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-1);
  width: 100%;
  padding: var(--space-8) var(--space-4);
  border: 1px dashed var(--border-strong);
  border-radius: var(--radius-md);
  background: var(--bg-subtle);
  color: var(--text-secondary);
  text-align: center;
  transition:
    border-color var(--transition-fast),
    background-color var(--transition-fast);
}

.visual-upload__zone:hover {
  border-color: var(--brand);
  background: var(--brand-soft);
}

.visual-upload__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  margin-bottom: var(--space-1);
  border-radius: 50%;
  background: var(--surface);
  color: var(--brand);
  box-shadow: var(--shadow-sm);
}

.visual-upload__icon--spin {
  animation: visual-spin 0.9s linear infinite;
}

.visual-upload__title {
  color: var(--text);
  font-size: var(--text-sm);
  font-weight: 600;
}

.visual-upload__hint {
  color: var(--text-secondary);
  font-size: var(--text-xs);
}

.visual-upload__formats {
  color: var(--text-muted);
  font-size: var(--text-xs);
}

.file-preview {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-subtle);
}

.file-preview__thumb {
  flex: none;
  width: 72px;
  height: 54px;
  border-radius: var(--radius-xs);
  background: var(--bg-inset);
  object-fit: cover;
}

.file-preview__meta {
  flex: 1 1 auto;
  min-width: 0;
}

.file-preview__name {
  overflow: hidden;
  color: var(--text);
  font-size: var(--text-sm);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-preview__size {
  color: var(--text-muted);
  font-size: var(--text-xs);
}

.file-preview__actions {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  gap: var(--space-1);
}

.visual-field__label {
  display: block;
  margin-bottom: var(--space-1);
  color: var(--text-secondary);
  font-size: var(--text-xs);
  font-weight: 600;
}

.visual-field__input {
  width: 100%;
}

.visual-field__input--invalid,
.visual-field__input--invalid:focus {
  border-color: var(--danger);
  box-shadow: 0 0 0 3px var(--danger-soft);
}

.visual-field__error {
  margin-top: var(--space-1);
  color: var(--danger);
  font-size: var(--text-xs);
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.visual-url-preview {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-height: 72px;
  margin-top: var(--space-3);
  padding: var(--space-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--bg-subtle);
}

.visual-url-preview__img {
  flex: none;
  width: 72px;
  height: 54px;
  border-radius: var(--radius-xs);
  background: var(--bg-inset);
  object-fit: cover;
}

.visual-url-preview__meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.visual-url-preview__label {
  color: var(--text-muted);
  font-size: var(--text-xs);
}

.visual-url-preview__host {
  overflow: hidden;
  color: var(--text-secondary);
  font-family: var(--font-mono);
  font-size: var(--text-xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.visual-url-preview__placeholder,
.visual-url-preview__fallback {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  color: var(--text-muted);
  font-size: var(--text-xs);
}

.visual-query {
  margin-top: var(--space-4);
}

.visual-file-input {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

@keyframes visual-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 480px) {
  .visual-tabs {
    display: flex;
    width: 100%;
  }

  .visual-tabs__tab {
    flex: 1 1 0;
    justify-content: center;
    padding-inline: 8px;
  }

  .file-preview {
    flex-wrap: wrap;
  }

  .file-preview__actions {
    width: 100%;
    justify-content: flex-end;
  }
}

@media (prefers-reduced-motion: reduce) {
  .visual-upload__icon--spin {
    animation: none;
  }
}
</style>
