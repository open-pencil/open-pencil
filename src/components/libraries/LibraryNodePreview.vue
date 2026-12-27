<script setup lang="ts">
import { useObjectUrl } from '@vueuse/core'
import { computed, shallowRef, watch } from 'vue'

import {
  exportBounds,
  MAX_RASTER_PIXELS,
  renderNodesToImage
} from '@open-pencil/core/io/formats/raster'
import type { SceneGraph } from '@open-pencil/scene-graph'

import { useEditorStore } from '@/app/editor/active-store'
import { ensureGraphFonts } from '@/app/editor/fonts'

/**
 * A layer of any graph, such as a library's or a preview's, drawn with the editor's renderer.
 * It fits in `size` pixels, or with `scale` is drawn at that pixel density and shown `zoom` times
 * its own size, shrinking only to fit its container. A changed `version` draws it again.
 */
const {
  graph,
  nodeId,
  alt,
  size = 320,
  scale,
  zoom = 1,
  version
} = defineProps<{
  graph: SceneGraph
  nodeId: string
  alt: string
  size?: number
  scale?: number
  zoom?: number
  version?: number
}>()
const editor = useEditorStore()
const blob = shallowRef<Blob | null>(null)
const url = useObjectUrl(blob)
const width = shallowRef<number | null>(null)
let requestId = 0

/**
 * `requested`, lowered until what the layer draws, effects and strokes included, fits the largest
 * image a raster holds once its edges round up to whole pixels.
 */
function rasterDensity(nodeId: string, requested: number): number {
  const bounds = exportBounds(graph, [nodeId])
  if (!bounds) return requested
  const width = Math.max(bounds.maxX - bounds.minX, 1)
  const height = Math.max(bounds.maxY - bounds.minY, 1)
  let density = Math.min(requested, Math.sqrt(MAX_RASTER_PIXELS / (width * height)))
  while (
    density > 0 &&
    Math.ceil(width * density) * Math.ceil(height * density) > MAX_RASTER_PIXELS
  )
    density *= 0.99
  return density
}

watch(
  () => [graph, nodeId, size, scale, version] as const,
  async () => {
    const request = ++requestId
    const renderer = editor.renderer
    const node = graph.getNode(nodeId)
    const pageId = graph.pageOf(nodeId)
    if (!renderer || !node || !pageId) return
    const maxDimension = Math.max(node.width, node.height, 1)
    const density = rasterDensity(nodeId, scale ?? size / maxDimension)
    // Text from a library this document has not used yet needs its faces before it draws. Nothing
    // shows the layer meanwhile, and hiding it would announce a change that draws it again.
    const data = await ensureGraphFonts(graph, [nodeId], renderer, { hide: false })
      .then(() =>
        renderNodesToImage(renderer.ck, renderer, graph, pageId, [nodeId], {
          scale: density,
          format: 'PNG'
        })
      )
      .catch(() => null)
    if (request !== requestId) return
    blob.value = data ? new Blob([data], { type: 'image/png' }) : null
    width.value = scale ? node.width * zoom : null
  },
  { immediate: true }
)

const style = computed(() => (width.value ? { width: `${width.value}px` } : undefined))
</script>

<template>
  <img
    v-if="url"
    :src="url"
    :alt="alt"
    :style="style"
    :class="
      scale ? 'max-h-full max-w-full object-contain' : 'max-h-[60vh] max-w-[80%] object-contain'
    "
  />
  <icon-lucide-loader-2 v-else class="size-5 animate-spin motion-reduce:animate-none text-muted" />
</template>
