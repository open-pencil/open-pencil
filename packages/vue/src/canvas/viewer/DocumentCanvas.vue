<script setup lang="ts">
import { decode, parseFilename } from 'ufo'
import { onUnmounted, shallowRef, watch } from 'vue'

import { anySignal, DEADLINE_MS } from '@open-pencil/std/timing'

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
/** The canvas could not start, as without WebGL: nothing will show, whatever opens. */
let canvasFailed = false

/** The download of a document, its body included, may take as long as a large transfer. */
const DOWNLOAD_DEADLINE_MS = DEADLINE_MS.transfer

async function fileOf(source: string | File, cancelled: AbortSignal): Promise<File> {
  if (typeof source !== 'string') return source
  const signal = anySignal([cancelled, AbortSignal.timeout(DOWNLOAD_DEADLINE_MS)])
  const response = await fetch(source, { signal })
  if (!response.ok) throw new Error(`${source} answered ${response.status}`)
  const name = decode(parseFilename(source, { strict: false }) ?? '') || 'Document'
  return new File([await response.blob()], name)
}

function fail(error: unknown) {
  status.value = 'failed'
  emit('failed', error)
}

async function show() {
  if (canvasFailed) return
  opening?.abort()
  const controller = new AbortController()
  opening = controller
  status.value = 'opening'
  try {
    const file = await fileOf(src, controller.signal)
    const found = await showDocument(editor, file, { node, signal: controller.signal })
    if (controller.signal.aborted) return
    status.value = 'shown'
    emit('shown', found)
  } catch (error) {
    if (controller.signal.aborted) return
    fail(error)
  }
}

function onCanvasFailed(error: unknown) {
  canvasFailed = true
  opening?.abort()
  fail(error)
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
