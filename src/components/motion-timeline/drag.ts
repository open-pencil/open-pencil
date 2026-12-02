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

  function start(event: PointerEvent, drag: TimelineDrag) {
    if (event.button !== 0 || !(event.currentTarget instanceof HTMLElement)) return
    event.preventDefault()
    const target = event.currentTarget
    target.setPointerCapture(event.pointerId)
    const from = event.clientX
    let preview: ReturnType<typeof store.beginNodePreview> | null = null

    const move = (moved: PointerEvent) => {
      const dx = moved.clientX - from
      if (!preview && Math.abs(dx) < DRAG_THRESHOLD) return
      preview ??= store.beginNodePreview(drag.label)
      preview.update(drag.nodeId, drag.apply(dx / scale.pixelsPerSecond.value, snap))
    }
    const end = (cancelled: boolean) => {
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', up)
      target.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', escape, true)
      if (!preview) {
        if (!cancelled) drag.click()
        return
      }
      if (cancelled) preview.cancel()
      else preview.commit()
    }
    const up = () => end(false)
    const cancel = () => end(true)
    const escape = (key: KeyboardEvent) => {
      if (key.code !== 'Escape') return
      key.stopPropagation()
      end(true)
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', up)
    target.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', escape, true)
  }

  return { start, snap }
}
