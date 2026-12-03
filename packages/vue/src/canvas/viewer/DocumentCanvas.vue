<script setup lang="ts">
import { onUnmounted, shallowRef, watch } from 'vue'

import { anySignal } from '@open-pencil/std/timing'

import CanvasRoot from '#vue/canvas/CanvasRoot.vue'
import CanvasSurface from '#vue/canvas/CanvasSurface.vue'
import { provideEditor } from '#vue/editor/context'

import { downloadDocument } from './download'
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
/** Stops every opening for good: once unmounted, or once the canvas cannot start (no WebGL). */
const stopped = new AbortController()

function fail(error: unknown) {
  status.value = 'failed'
  emit('failed', error)
}

// Each change of document or layer cancels the opening before it.
watch(
  () => [src, node] as const,
  async ([source, layer], _, onCleanup) => {
    if (stopped.signal.aborted) return
    const replaced = new AbortController()
    onCleanup(() => replaced.abort())
    const signal = anySignal([stopped.signal, replaced.signal])
    status.value = 'opening'
    try {
      const file = typeof source === 'string' ? await downloadDocument(source, signal) : source
      const found = await showDocument(editor, file, { node: layer, signal })
      if (signal.aborted) return
      status.value = 'shown'
      emit('shown', found)
    } catch (error) {
      if (!signal.aborted) fail(error)
    }
  },
  { immediate: true }
)

watch(
  () => theme,
  (value) => {
    editor.state.theme = value
    editor.requestRepaint()
  },
  { immediate: true }
)

function onCanvasFailed(error: unknown) {
  stopped.abort()
  fail(error)
}

onUnmounted(() => {
  stopped.abort()
  // The document's reader holds a worker and the archive until it is released.
  editor.releaseGraphResources(editor.graph)
  editor.dispose()
})
</script>

<template>
  <div class="relative overflow-hidden" :data-status="status">
    <CanvasRoot :show-rulers="false" @failed="onCanvasFailed">
      <CanvasSurface class="absolute inset-0 size-full" />
    </CanvasRoot>
    <slot :status="status" />
  </div>
</template>
