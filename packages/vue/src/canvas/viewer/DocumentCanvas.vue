<script setup lang="ts">
import { onUnmounted, shallowRef, watch } from 'vue'

import CanvasRoot from '#vue/canvas/CanvasRoot.vue'
import CanvasSurface from '#vue/canvas/CanvasSurface.vue'
import { provideEditor } from '#vue/editor/context'

import { createViewerEditor } from './editor'
import { showDocument } from './show'

/**
 * A document shown read-only on a live canvas, framed on one of its layers: for a page of
 * documentation or a design review that shows a design as it is, which its visitor can pan and
 * zoom. The host serves the engine's files, as `openPencil()` from `@open-pencil/core/node/vite`
 * does.
 */
const {
  src,
  node,
  theme = 'light'
} = defineProps<{
  /** The `.fig` file to show, or its address. */
  src: string | File
  /** A layer to frame, by its name or ID; the first page is fitted without one. */
  node?: string
  theme?: 'light' | 'dark'
}>()

const emit = defineEmits<{
  /** The document shows, `found` saying whether the layer asked for was framed. */
  shown: [found: boolean]
  failed: [error: unknown]
}>()

const editor = createViewerEditor()
provideEditor(editor)

const status = shallowRef<'opening' | 'shown' | 'failed'>('opening')
let opening: AbortController | null = null

async function fileOf(source: string | File, signal: AbortSignal): Promise<File> {
  if (typeof source !== 'string') return source
  const response = await fetch(source, { signal })
  if (!response.ok) throw new Error(`${source} answered ${response.status}`)
  const name = new URL(source, globalThis.location.href).pathname.split('/').at(-1) ?? 'Document'
  return new File([await response.blob()], name)
}

async function show() {
  opening?.abort()
  const controller = new AbortController()
  opening = controller
  status.value = 'opening'
  try {
    const file = await fileOf(src, controller.signal)
    const found = await showDocument(editor, file, { node, signal: controller.signal })
    status.value = 'shown'
    emit('shown', found)
  } catch (error) {
    if (controller.signal.aborted) return
    status.value = 'failed'
    emit('failed', error)
  }
}

watch(
  () => theme,
  (value) => {
    editor.state.theme = value
    editor.requestRepaint()
  },
  { immediate: true }
)
watch(() => [src, node], show, { immediate: true })

onUnmounted(() => {
  opening?.abort()
  editor.dispose()
})
</script>

<template>
  <div class="relative overflow-hidden" :data-status="status">
    <CanvasRoot :show-rulers="false">
      <CanvasSurface class="absolute inset-0 size-full" />
    </CanvasRoot>
    <slot :status="status" />
  </div>
</template>
