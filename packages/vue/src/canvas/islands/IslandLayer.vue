<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { isEqual } from 'es-toolkit'
import { computed, shallowRef, watch } from 'vue'

import { liveFrames, type EditorState, type LiveInputs } from '@open-pencil/core'
import type { ViewportTransform } from '@open-pencil/core/geometry'
import { rectToVisualBounds } from '@open-pencil/scene-graph/geometry'

import { useEditor } from '#vue/editor/context'

import { islandExtent, reaches } from './extent'
import Island from './Island.vue'
import { useIslandTokens } from './tokens'

/**
 * The live islands of a canvas pane, laid over the canvas at its pan and zoom: every layer holding
 * a control while the pane previews, or those of the frames played in place while it is edited.
 * The canvas leaves these layers to the islands; wheel gestures over them still pan and zoom it.
 */
const { view, canvas, drawn } = defineProps<{
  /** The pane's own state: its pan, zoom, and page, and what plays on it. */
  view: LiveInputs & Pick<EditorState, 'panX' | 'panY' | 'zoom' | 'renderVersion'>
  /** The canvas the islands lie over: its size says which are in view, and it takes their wheel gestures. */
  canvas: HTMLElement | null
  /**
   * The pan and zoom of the canvas's last drawn frame. The islands follow it rather than the
   * live view, which runs ahead of the drawing while panning and zooming fast.
   */
  drawn?: ViewportTransform | null
}>()

const placement = computed(() => drawn ?? view)
const editor = useEditor()
const live = computed(() => liveFrames(editor.graph, view))

const tokens = useIslandTokens(computed(() => live.value.islands.length > 0))

const { width, height } = useElementSize(() => canvas)
// Where each island reaches as designed, read again on an edit.
const extents = computed(() => {
  void editor.state.sceneVersion
  return live.value.islands.map(({ id }) => ({ id, extent: islandExtent(editor.graph, id) }))
})
/** The part of the page in view and a screen around it, so an island is there before panning shows it. */
const area = computed(() => {
  const { panX, panY, zoom } = placement.value
  return rectToVisualBounds({
    x: (-panX - width.value) / zoom,
    y: (-panY - height.value) / zoom,
    width: (width.value * 3) / zoom,
    height: (height.value * 3) / zoom
  })
})
/** The islands that reach into it, and those that did, which keep their state. */
const reached = shallowRef<ReadonlySet<string>>(new Set())
watch(
  () =>
    extents.value
      .filter(({ id, extent }) => reached.value.has(id) || reaches(extent, area.value))
      .map(({ id }) => id),
  (ids) => {
    if (!isEqual(ids, [...reached.value])) reached.value = new Set(ids)
  },
  { immediate: true }
)

const islands = computed(() => {
  void editor.state.sceneVersion
  // A playing frame dragged on the canvas moves before the drag changes the document.
  if (live.value.inPlace) void view.renderVersion
  const mounted = live.value.islands.filter(({ id }) => reached.value.has(id))
  return mounted.map(({ id, run }) => ({
    id,
    revision: run.revision,
    position: editor.graph.getAbsolutePosition(id)
  }))
})

const areaInView = () => area.value

/** Beside an edited canvas the islands take the pointer only from Move, so every tool draws over them. */
const interactive = computed(
  () => live.value.inPlace === null || editor.state.activeTool === 'SELECT'
)

/** Using a frame that plays in place selects it, so its header offers to stop it. */
function selectPlaying(id: string) {
  if (live.value.inPlace && !editor.state.selectedIds.has(id)) editor.select([id])
}

function forwardWheel(event: WheelEvent) {
  if (!canvas) return
  event.preventDefault()
  canvas.dispatchEvent(new WheelEvent(event.type, event))
}
</script>

<template>
  <div
    v-if="islands.length > 0"
    class="pointer-events-none absolute inset-0 overflow-hidden"
    data-test-id="play-islands"
    @wheel="forwardWheel"
  >
    <div
      class="absolute top-0 inset-s-0 origin-top-left"
      :style="{
        transform: `translate(${placement.panX}px, ${placement.panY}px) scale(${placement.zoom})`
      }"
    >
      <Island
        v-for="island in islands"
        :key="island.id"
        :root-id="island.id"
        :view="view"
        :revision="island.revision"
        :tokens="tokens"
        :area="areaInView"
        :class="['absolute w-max', interactive ? 'pointer-events-auto' : 'pointer-events-none']"
        @pointerdown.capture="selectPlaying(island.id)"
        :style="{ left: `${island.position.x}px`, top: `${island.position.y}px` }"
      />
    </div>
  </div>
</template>
