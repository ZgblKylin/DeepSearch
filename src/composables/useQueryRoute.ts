import { computed, ref } from 'vue'

interface LocationState {
  query: string
  imageQuery: string | null
  imageUrl: string
}

function readLocationState(): LocationState {
  const empty: LocationState = { query: '', imageQuery: null, imageUrl: '' }
  if (typeof window === 'undefined') return empty
  try {
    const params = new URLSearchParams(window.location.search)
    const imageQuery = params.has('image') ? (params.get('image') ?? '').trim() : null
    return {
      query: (params.get('q') ?? '').trim(),
      imageQuery,
      imageUrl: imageQuery === null ? '' : (params.get('imageUrl') ?? '').trim(),
    }
  } catch {
    return empty
  }
}

const initialLocation = readLocationState()

/** 当前查询串（唯一事实来源）；空串表示首页 */
const query = ref<string>(initialLocation.query)
/** 图像模式查询串；null 表示不在图像页，空串表示图像首页 */
const imageQuery = ref<string | null>(initialLocation.imageQuery)
/** 图像模式中的图片链接（image_to_image 的 URL 形式） */
const imageUrl = ref<string>(initialLocation.imageUrl)
/** 当前是否处于图像页（q 与 image 同时存在时以图像页为准） */
const isImageMode = computed<boolean>(() => imageQuery.value !== null)

function buildTarget(value: string): string {
  if (!value) return window.location.pathname
  return `${window.location.pathname}?${new URLSearchParams({ q: value }).toString()}`
}

function buildImageTarget(value: string, url: string): string {
  const params = new URLSearchParams({ image: value })
  if (url) params.set('imageUrl', url)
  return `${window.location.pathname}?${params.toString()}`
}

function buildImageHref(value: string, url: string): string {
  const params = new URLSearchParams({ image: value })
  if (url) params.set('imageUrl', url)
  const search = `?${params.toString()}`
  if (typeof window === 'undefined') return search
  return `${window.location.pathname}${search}`
}

function clearImageState(): void {
  imageQuery.value = null
  imageUrl.value = ''
}

/**
 * 查询串路由（不引入 Vue Router）：
 * - `query`：当前 q；
 * - `navigate(q)`：写 `?q=` 并 pushState（空 q 回首页并删除查询串），同时清空图像状态；
 * - `goHome()`：等价 navigate('')；
 * - `imageQuery` / `imageUrl` / `isImageMode`：图像页路由状态；
 * - `navigateImage(query, imageUrl)`：写 `?image=<query>`（空查询也保留 `image=`），
 *   imageUrl 非空时追加 `imageUrl`，清空 q 并 pushState；
 * - `imageHref(query, imageUrl)`：只构造图像路由地址，不导航；
 * - `syncFromLocation()`：popstate 时从地址栏恢复全部路由状态。
 */
export function useQueryRoute() {
  function navigate(next: string): void {
    const value = next.trim()
    if (typeof window === 'undefined') {
      query.value = value
      clearImageState()
      return
    }
    const target = buildTarget(value)
    const current = `${window.location.pathname}${window.location.search}`
    query.value = value
    clearImageState()
    if (target !== current) {
      window.history.pushState(null, '', target)
    }
  }

  function goHome(): void {
    navigate('')
  }

  function navigateImage(next = '', nextImageUrl = ''): void {
    const value = (next ?? '').trim()
    const url = (nextImageUrl ?? '').trim()
    if (typeof window === 'undefined') {
      query.value = ''
      imageQuery.value = value
      imageUrl.value = url
      return
    }
    const target = buildImageTarget(value, url)
    const current = `${window.location.pathname}${window.location.search}`
    query.value = ''
    imageQuery.value = value
    imageUrl.value = url
    if (target !== current) {
      window.history.pushState(null, '', target)
    }
  }

  function imageHref(next = '', nextImageUrl = ''): string {
    return buildImageHref((next ?? '').trim(), (nextImageUrl ?? '').trim())
  }

  function syncFromLocation(): void {
    const state = readLocationState()
    query.value = state.query
    imageQuery.value = state.imageQuery
    imageUrl.value = state.imageUrl
  }

  return {
    query,
    imageQuery,
    imageUrl,
    isImageMode,
    navigate,
    navigateImage,
    imageHref,
    goHome,
    syncFromLocation,
  }
}
