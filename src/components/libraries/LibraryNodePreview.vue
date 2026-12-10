<script setup lang="ts">
import { useObjectUrl } from '@vueuse/core'
import { computed, shallowRef, watch } from 'vue'

import { renderNodesToImage } from '@open-pencil/core/io/formats/raster'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import { useEditorStore } from '@/app/editor/active-store'

/**
 * A layer of any graph, such as a library's or a preview's, drawn with the editor's renderer.
 * It fits in `size` pixels, or with `scale` keeps its own size at that pixel density, shrinking
 * only to fit its container. A changed `version` draws it again.
 */
const {
  graph,
  nodeId,
  alt,
  size = 320,
  scale,
  version
} = defineProps<{
  graph: SceneGraph
  nodeId: string
  alt: string
  size?: number
  scale?: number
  version?: number
}>()
const editor = useEditorStore()
const blob = shallowRef<Blob | null>(null)
const url = useObjectUrl(blob)
const width = shallowRef<number | null>(null)
let requestId = 0

function pageOf(node: SceneNode): SceneNode | undefined {
  let current: SceneNode | undefined = node
  while (current && current.type !== 'CANVAS')
    current = current.parentId ? graph.getNode(current.parentId) : undefined
  return current
}

watch(
  () => [graph, nodeId, size, scale, version] as const,
  async () => {
    const request = ++requestId
    const renderer = editor.renderer
    const node = graph.getNode(nodeId)
    const page = node ? pageOf(node) : undefined
    if (!renderer || !node || !page) return
    const maxDimension = Math.max(node.width, node.height, 1)
    const data = await renderNodesToImage(renderer.ck, renderer, graph, page.id, [nodeId], {
      scale: scale ?? size / maxDimension,
      format: 'PNG'
    })
    if (request !== requestId) return
    blob.value = data ? new Blob([data], { type: 'image/png' }) : null
    width.value = scale ? node.width : null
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
