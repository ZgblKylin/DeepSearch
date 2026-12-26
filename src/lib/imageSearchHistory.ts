/**
 * 图像搜索历史（本地记忆）。
 *
 * 只保存文本查询；按最近使用排序、去重并限制条数。读取通过 localStorage 安全封装，
 * 存储不可用时退化为空列表。以图搜图的图片与图片链接不写入历史。
 */

import { IMAGE_QUERY_MAX_LENGTH } from '@/lib/imageSearch'
import { countQueryChars } from '@/lib/query'
import { STORAGE_KEYS, readJson, removeStorage, writeJson } from '@/lib/storage'

/** 保留的历史条数 */
export const MAX_IMAGE_SEARCH_HISTORY = 10

/** 归一化单条历史：非字符串、空白或超过长度上限时返回空串 */
function normalizeHistoryItem(value: unknown): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (!trimmed || countQueryChars(trimmed) > IMAGE_QUERY_MAX_LENGTH) return ''
  return trimmed
}

/** 读取历史；过滤非法项、去重并截断，保证 UI 可安全使用 */
export function readImageSearchHistory(): string[] {
  const raw = readJson(STORAGE_KEYS.imageHistory)
  if (!Array.isArray(raw)) return []

  const seen = new Set<string>()
  const history: string[] = []
  for (const item of raw) {
    const value = normalizeHistoryItem(item)
    if (!value || seen.has(value)) continue
    seen.add(value)
    history.push(value)
    if (history.length >= MAX_IMAGE_SEARCH_HISTORY) break
  }
  return history
}

/** 追加一次图像查询；返回更新后的列表（最新在前） */
export function addImageSearchHistory(query: string): string[] {
  const value = normalizeHistoryItem(query)
  const current = readImageSearchHistory()
  if (!value) return current

  const next = [value, ...current.filter((item) => item !== value)].slice(
    0,
    MAX_IMAGE_SEARCH_HISTORY,
  )
  writeJson(STORAGE_KEYS.imageHistory, next)
  return next
}

/** 清空图像搜索历史 */
export function clearImageSearchHistory(): void {
  removeStorage(STORAGE_KEYS.imageHistory)
}
