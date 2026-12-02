import { tryOnScopeDispose, useEventListener } from '@vueuse/core'

import type { SceneNode } from '@open-pencil/scene-graph'
import { TIMELINE_FPS } from '@open-pencil/scene-graph/motion'

import type { EditorStore } from '@/app/editor/active-store'

import type { useTimelinePlayhead } from './playhead'
import type { useTimelineScale } from './scale'

/** How far a press moves, in pixels, before it is a drag rather than a click. */
const DRAG_THRESHOLD = 3
/** How near the playhead, in pixels, a dragged time snaps onto it. */
const SNAP_DISTANCE = 6

/** Snaps a time onto the playhead when near it, else onto a whole frame. */
export type SnapTime = (seconds: number) => number

export interface TimelineDrag {
  /** The undo label of the drag's one step. */
  label: string
  nodeId: string
  /** The layer's changes with the drag moved `delta` seconds from where it started. */
  apply: (delta: number, snap: SnapTime) => Partial<SceneNode>
  /** A press that never moved far enough to drag. */
  click: () => void
}

/**
 * Drags along the timeline: a keyframe retimed, a preset moved or trimmed. The layer changes as
 * the pointer moves and the whole drag is one undo step; Escape puts it back.
 */
export function useTimelineDrag(context: {
  store: EditorStore
  scale: ReturnType<typeof useTimelineScale>
  playhead: ReturnType<typeof useTimelinePlayhead>
}) {
  const { store, scale, playhead } = context

  const snap: SnapTime = (seconds) => {
    const near = Math.abs(scale.x(seconds) - scale.x(playhead.time.value)) <= SNAP_DISTANCE
    if (near) return playhead.time.value
    return Math.round(seconds * TIMELINE_FPS) / TIMELINE_FPS
  }

  /** Ends the drag under way: dropped where it is, or put back. */
  let finish: ((cancelled: boolean) => void) | null = null
  // A timeline closed mid-drag puts the drag back rather than leave its preview open.
  tryOnScopeDispose(() => finish?.(true))

  function start(event: PointerEvent, drag: TimelineDrag) {
    if (event.button !== 0 || !(event.currentTarget instanceof HTMLElement)) return
    event.preventDefault()
    finish?.(true)
    const target = event.currentTarget
    target.setPointerCapture(event.pointerId)
    const from = event.clientX
    let preview: ReturnType<typeof store.beginNodePreview> | null = null

    const stops = [
      useEventListener(target, 'pointermove', (moved: PointerEvent) => {
        const dx = moved.clientX - from
        if (!preview && Math.abs(dx) < DRAG_THRESHOLD) return
        preview ??= store.beginNodePreview(drag.label)
        preview.update(drag.nodeId, drag.apply(dx / scale.pixelsPerSecond.value, snap))
      }),
      useEventListener(target, 'pointerup', () => finish?.(false)),
      useEventListener(target, 'pointercancel', () => finish?.(true)),
      useEventListener(
        window,
        'keydown',
        (key: KeyboardEvent) => {
          if (key.code !== 'Escape') return
          key.stopPropagation()
          finish?.(true)
        },
        { capture: true }
      )
    ]
    finish = (cancelled) => {
      finish = null
      for (const stop of stops) stop()
      if (!preview) {
        if (!cancelled) drag.click()
        return
      }
      if (cancelled) preview.cancel()
      else preview.commit()
    }
  }

  return { start, snap }
}
