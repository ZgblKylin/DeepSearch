<script setup lang="ts">
/**
 * 图像结果加载骨架：仅绘制 4:3 图块与标题行的占位，供 aria-live 状态区域之外
 * 的纯装饰层使用，读屏文案由 ImageResultsHeader 提供。
 */
const CARD_COUNT = 12
</script>

<template>
  <div class="image-skeleton" aria-hidden="true">
    <div v-for="index in CARD_COUNT" :key="index" class="image-skeleton__card">
      <span class="image-skeleton__media skeleton-shimmer" />
      <span class="image-skeleton__title skeleton-shimmer" />
      <span class="image-skeleton__meta skeleton-shimmer" />
    </div>
  </div>
</template>

<style scoped>
.image-skeleton {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: var(--space-4);
}

.image-skeleton__card {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  overflow: hidden;
  padding-bottom: var(--space-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--surface);
}

.image-skeleton__media {
  width: 100%;
  aspect-ratio: 4 / 3;
  border-radius: 0;
}

.image-skeleton__title {
  width: 76%;
  height: 14px;
  margin-inline: var(--space-3);
  border-radius: var(--radius-xs);
}

.image-skeleton__meta {
  width: 42%;
  height: 10px;
  margin-inline: var(--space-3);
  border-radius: var(--radius-xs);
}

.skeleton-shimmer {
  display: block;
  background: linear-gradient(
    90deg,
    var(--bg-inset) 25%,
    var(--surface-hover) 37%,
    var(--bg-inset) 63%
  );
  background-size: 400% 100%;
  animation: image-skeleton-shimmer 1.4s ease infinite;
}

@keyframes image-skeleton-shimmer {
  0% {
    background-position: 100% 50%;
  }

  100% {
    background-position: 0 50%;
  }
}

@media (max-width: 768px) {
  .image-skeleton {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-3);
  }
}

@media (max-width: 480px) {
  .image-skeleton {
    gap: var(--space-2);
  }
}

@media (prefers-reduced-motion: reduce) {
  .skeleton-shimmer {
    animation: none;
  }
}
</style>
