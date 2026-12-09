import { useElementSize } from '@vueuse/core'
import { computed, inject, provide, type InjectionKey, type Ref } from 'vue'

import {
  motionLayerOutline,
  motionOutline,
  motionTimeline,
  type MotionOutlineLayer
} from '@open-pencil/scene-graph/motion'
import { readSprite } from '@open-pencil/scene-graph/sprite'
import { useSceneComputed } from '@open-pencil/vue/internal/scene-computed'

import type { EditorStore } from '@/app/editor/active-store'
import {
  pageSpriteOf,
  timelineFrameOf,
  timelineUI,
  type TimelinePick
} from '@/app/editor/motion/timeline'
import { remToPx } from '@/app/shell/root-font-size'

import { useMotionLabels } from '../labels'
import { useTimelineDrag } from './drag'
import { useTimelinePlayhead } from './playhead'
import { useTimelineScale } from './scale'

/** The width of the row headers in rem; the lanes and the ruler start after it. */
export const TIMELINE_HEADS_REM = 15
/** Room either side of the timeline in its lanes, in rem, so its end keyframes show whole. */
const TIMELINE_INSET_REM = 0.75

function createMotionTimelineContext(store: EditorStore, lanes: Ref<HTMLElement | null>) {
  const ui = timelineUI(store)

  /**
   * The frame whose timeline shows: the one holding the selection, or the one shown last, or else
   * the page's sprite, whose frames a pixel document keeps in view.
   */
  const frameId = useSceneComputed(
    () =>
      timelineFrameOf(store.graph, store.state.selectedIds) ??
      store.state.motionPlayhead?.frameId ??
      pageSpriteOf(store.graph, store.state.currentPageId)
  )
  const frame = useSceneComputed(() =>
    frameId.value ? (store.graph.getNode(frameId.value) ?? null) : null
  )
  const duration = computed(() => (frame.value ? motionTimeline(frame.value).duration : 0))
  /** The sprite the frame draws, whose frames and layers the timeline shows in place of motion. */
  const sprite = useSceneComputed(() => (frame.value ? (readSprite(frame.value) ?? null) : null))
  const stored = useSceneComputed<MotionOutlineLayer[]>(() =>
    frameId.value ? motionOutline(store.graph, frameId.value) : []
  )

  const { width: lanesWidth } = useElementSize(lanes)
  const scale = useTimelineScale({
    duration,
    width: computed(() => lanesWidth.value - remToPx(TIMELINE_HEADS_REM)),
    inset: computed(() => remToPx(TIMELINE_INSET_REM)),
    zoom: ui.pixelsPerSecond,
    scrolled: ui.scrolled
  })
  const playhead = useTimelinePlayhead(store, frameId)
  const drag = useTimelineDrag({ store, scale, playhead })
  /** The frame's motion, with the layer a drag is changing drawn as the drag has it so far. */
  const outline = computed<MotionOutlineLayer[]>(() => {
    const changing = drag.live.value
    if (!changing) return stored.value
    return stored.value.map((layer) =>
      layer.node.id === changing.nodeId
        ? motionLayerOutline({ ...layer.node, ...changing.changes })
        : layer
    )
  })

  function pick(next: TimelinePick) {
    ui.pick.value = next
    store.select([next.nodeId])
  }

  function isPicked(kind: TimelinePick['kind'], nodeId: string, index: number, address?: string) {
    const current = ui.pick.value
    if (!current || current.kind !== kind || current.nodeId !== nodeId || current.index !== index)
      return false
    return current.kind === 'preset' || current.address === address
  }

  /** Whether a field's row is the one a pick is on. */
  function pickedTrack(nodeId: string, address: string): boolean {
    const current = ui.pick.value
    return (
      current !== null &&
      current.kind !== 'preset' &&
      current.nodeId === nodeId &&
      current.address === address
    )
  }

  return {
    store,
    drag,
    ui,
    frameId,
    frame,
    sprite,
    duration,
    outline,
    scale,
    playhead,
    labels: useMotionLabels(),
    pick,
    isPicked,
    pickedTrack
  }
}

export type MotionTimelineContext = ReturnType<typeof createMotionTimelineContext>

const KEY: InjectionKey<MotionTimelineContext> = Symbol('MotionTimeline')

/** Sets up the timeline's shared state for the parts under it. */
export function provideMotionTimeline(store: EditorStore, lanes: Ref<HTMLElement | null>) {
  const context = createMotionTimelineContext(store, lanes)
  provide(KEY, context)
  return context
}

export function useMotionTimeline(): MotionTimelineContext {
  const context = inject(KEY)
  if (!context) throw new Error('useMotionTimeline() must be used inside MotionTimeline')
  return context
}
