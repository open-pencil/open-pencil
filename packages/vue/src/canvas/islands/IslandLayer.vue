<script setup lang="ts">
import { useElementSize, useEventListener } from '@vueuse/core'
import { isEqual } from 'es-toolkit'
import { computed, shallowRef, watch } from 'vue'

import { flowScreen, liveFrames, type EditorState, type LiveInputs } from '@open-pencil/core'
import type { ViewportTransform } from '@open-pencil/core/geometry'
import { SCROLLER } from '@open-pencil/dom-css/export'
import { rectToVisualBounds } from '@open-pencil/scene-graph/geometry'

import { useEditor } from '#vue/editor/context'
import { useActiveWindow } from '#vue/lifecycle/active-window'

import { islandExtent, reaches } from './extent'
import FlowStage from './flow/FlowStage.vue'
import { scrollsAlong } from './flow/scrolling'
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
    run,
    // A deck's slides are not screens links go to.
    screen: flowScreen(editor.graph, id) !== undefined,
    position: editor.graph.getAbsolutePosition(id)
  }))
})

const areaInView = () => area.value

/** Beside an edited canvas the islands take the pointer only from Move, so every tool draws over them. */
const interactive = computed(
  () => live.value.inPlace === null || editor.state.activeTool === 'SELECT'
)

/** Stands for a screen pressed last in another pane. */
const ELSEWHERE = ''
/** The screen pressed last, in any pane, which takes Escape. */
const pressed = shallowRef<string | null>(null)
useEventListener(
  useActiveWindow(),
  'pointerdown',
  (event: PointerEvent) => {
    const onScreen = event
      .composedPath()
      .some((at) => at instanceof HTMLElement && at.dataset.screen !== undefined)
    if (onScreen) pressed.value = ELSEWHERE
  },
  { capture: true }
)
/** Before any is pressed, the only one playing takes it. */
function takesEscape(id: string) {
  if (editor.state.fullScreenPreview) return false
  return (
    pressed.value === id ||
    (pressed.value === null && islands.value.filter(({ screen }) => screen).length === 1)
  )
}

/** Using a frame that plays in place selects it, so its header offers to stop it. */
function use(id: string) {
  pressed.value = id
  if (live.value.inPlace && !editor.state.selectedIds.has(id)) editor.select([id])
}

/** Whether a part of a screen under the pointer scrolls the way the wheel turns. */
function scrolls(event: WheelEvent): boolean {
  // A pinch arrives as a wheel with Ctrl held, and zooms the canvas.
  if (event.ctrlKey || event.metaKey) return false
  const across = Math.abs(event.deltaX) > Math.abs(event.deltaY)
  return event.composedPath().some((at) => {
    if (!(at instanceof HTMLElement) || !at.hasAttribute(SCROLLER)) return false
    const { x, y } = scrollsAlong(at)
    return across ? x && at.scrollWidth > at.clientWidth : y && at.scrollHeight > at.clientHeight
  })
}

function forwardWheel(event: WheelEvent) {
  if (!canvas || scrolls(event)) return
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
      <div
        v-for="island in islands"
        :key="island.id"
        :class="['absolute w-max', interactive ? 'pointer-events-auto' : 'pointer-events-none']"
        :style="{ left: `${island.position.x}px`, top: `${island.position.y}px` }"
        @pointerdown.capture="use(island.id)"
      >
        <FlowStage
          v-if="island.screen"
          :start-id="island.id"
          :run="island.run"
          :view="view"
          :interactive="interactive"
          :active="takesEscape(island.id)"
          :tokens="tokens"
          :area="areaInView"
        />
        <Island
          v-else
          :root-id="island.id"
          :view="view"
          :revision="island.run.revision"
          :tokens="tokens"
          :area="areaInView"
        />
      </div>
    </div>
  </div>
</template>
