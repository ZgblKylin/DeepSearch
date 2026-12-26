/**
 * 以图搜图弹窗的打开状态（轻量模块级单例）。
 *
 * 搜索栏与图像首页 hero 都可能触发弹窗，但整个 ImageView 只渲染一个弹窗实例：
 * 各入口只负责把 open 置为 true，具体渲染与关闭由 ImageView 统一处理。
 */

import { ref } from 'vue'

/** 弹窗是否打开；ImageView 卸载时显式关闭，避免再次进入时自动弹出 */
const open = ref(false)

export function useImageVisualSearch() {
  function openDialog(): void {
    open.value = true
  }

  function closeDialog(): void {
    open.value = false
  }

  return { open, openDialog, closeDialog }
}
