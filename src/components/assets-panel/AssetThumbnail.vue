<script setup lang="ts">
import { useElementVisibility, useObjectUrl } from '@vueuse/core'
import { computed, useTemplateRef, watch } from 'vue'

import { ASSET_GRID_THUMBNAIL_SIZE, ASSET_THUMBNAIL_RENDER_SCALE } from '@/constants'

import { paintThumbnail, useLayerThumbnail } from './useLayerThumbnail'

// A library asset arrives drawn: its revision carries a PNG, as no layer here draws it.
const { nodeId, png, alt, size } = defineProps<{
  nodeId?: string
  png?: Uint8Array
  alt: string
  size: number
}>()

const isGridThumbnail = computed(() => size === ASSET_GRID_THUMBNAIL_SIZE)
const thumbnail = useTemplateRef<HTMLElement>('thumbnail')
const isVisible = useElementVisibility(thumbnail)
const pngBlob = computed(() =>
  png ? new Blob([new Uint8Array(png)], { type: 'image/png' }) : null
)
const pngURL = useObjectUrl(pngBlob)

const pixels = useLayerThumbnail(
  () => (png ? undefined : nodeId),
  () => size * ASSET_THUMBNAIL_RENDER_SCALE,
  isVisible
)
const preview = useTemplateRef<HTMLCanvasElement>('preview')
watch(
  [preview, pixels],
  ([canvas, drawn]) => {
    if (canvas && drawn) paintThumbnail(canvas, drawn)
  },
  { flush: 'post' }
)
</script>

<template>
  <div
    ref="thumbnail"
    data-slot="asset-thumbnail"
    :class="[
      'flex shrink-0 items-center justify-center overflow-hidden rounded bg-canvas/60',
      isGridThumbnail ? 'size-24' : 'size-10'
    ]"
  >
    <img
      v-if="pngURL"
      :src="pngURL"
      :alt="alt"
      class="max-h-full max-w-full object-contain"
      draggable="false"
    />
    <!-- A canvas keeps the color space of its first drawing, so another one takes a new canvas. -->
    <canvas
      v-else-if="pixels"
      ref="preview"
      :key="pixels.colorSpace"
      role="img"
      :aria-label="alt"
      class="max-h-full max-w-full"
    />
    <icon-lucide-component v-else class="size-4 text-component" aria-hidden="true" />
  </div>
</template>
