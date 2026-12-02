<script setup lang="ts">
import { useElementVisibility, useObjectUrl } from '@vueuse/core'
import { computed, useTemplateRef, watch } from 'vue'

import { paintThumbnail } from '@/app/editor/thumbnails/paint'
import { ASSET_GRID_THUMBNAIL_SIZE, ASSET_THUMBNAIL_RENDER_SCALE } from '@/constants'

import { useLayerThumbnail } from './useLayerThumbnail'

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

const drawn = useLayerThumbnail(
  () => (png ? undefined : nodeId),
  () => size * ASSET_THUMBNAIL_RENDER_SCALE,
  isVisible
)
const preview = useTemplateRef<HTMLCanvasElement>('preview')
watch(
  [preview, drawn],
  ([canvas, layer]) => {
    if (canvas && layer) paintThumbnail(canvas, layer.pixels)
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
      v-else-if="drawn"
      ref="preview"
      :key="drawn.pixels.colorSpace"
      role="img"
      :aria-label="alt"
      class="max-h-full max-w-full"
    />
    <span v-else class="contents" aria-hidden="true">
      <slot><icon-lucide-component class="size-4 text-component" /></slot>
    </span>
  </div>
</template>
