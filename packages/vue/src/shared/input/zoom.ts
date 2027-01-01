import { NO_INSETS, type Editor } from '@open-pencil/core'
import type { Rect } from '@open-pencil/scene-graph/primitives'

import { isPastPointerDragThreshold } from '#vue/shared/input/drag-threshold'
import { createRafScheduler } from '#vue/shared/input/raf-scheduler'
import type { DragState } from '#vue/shared/input/types'

/** What a click of the zoom tool multiplies the zoom by, or divides it by with Alt, as in Figma. */
const ZOOM_TOOL_STEP = 2

/**
 * Exponential zoom per horizontal screen pixel while scrubbing: 80 px doubles or halves the zoom
 * at `zoomSpeed = 1`, staying responsive even when starting near a viewport edge.
 */
const SCRUB_ZOOM_PER_PX = Math.LN2 / 80

export interface ZoomDragNavigation {
  move: () => void
  end: () => void
}

export interface ZoomDragOptions {
  /** Dragging scrubs zoom smoothly around the press point instead of drawing a zoom marquee. */
  scrubby?: boolean
  /** Multiplier for how far scrubby zoom moves per pixel; 1 is the default rate. */
  zoomSpeed?: () => number
  /** Navigation phase lifecycle for continuous scrubbing, matching pan and wheel zoom. */
  navigation?: ZoomDragNavigation
  /** Whether the owning canvas is still active; avoids restoring a viewport onto another pane. */
  isActive?: () => boolean
}

interface ZoomPoint {
  /** Canvas coordinates. */
  cx: number
  cy: number
  /** Screen pixels from the canvas's top left. */
  sx: number
  sy: number
}

function boxBetween(a: ZoomPoint, b: ZoomPoint): Rect {
  return {
    x: Math.min(a.cx, b.cx),
    y: Math.min(a.cy, b.cy),
    width: Math.abs(b.cx - a.cx),
    height: Math.abs(b.cy - a.cy)
  }
}

/**
 * A press of the zoom tool, which Figma gives while Z is held. On release a click zooms in twice
 * about the point, or out with Alt. When `scrubby` is on, dragging right zooms in and dragging left
 * zooms out continuously about the press point; otherwise a drag shows a marquee and fills the
 * whole canvas with its box, or with Alt zooms out twice about the box's centre.
 */
export function startZoomDrag(
  start: ZoomPoint,
  altKey: boolean,
  editor: Editor,
  setDrag: (d: DragState) => void,
  options?: ZoomDragOptions
) {
  const scrubby = options?.scrubby ?? false
  const startGraph = editor.graph
  const startPageId = editor.state.currentPageId
  const initialZoom = editor.state.zoom
  const initialPanX = editor.state.panX
  const initialPanY = editor.state.panY
  let end = start
  let zoomOut = altKey
  let dragged = false
  let lastSx = start.sx
  let pendingDx = 0

  function isSameContext(): boolean {
    return (
      (options?.isActive?.() ?? true) &&
      editor.graph === startGraph &&
      editor.state.currentPageId === startPageId
    )
  }

  function flushScrub() {
    if (pendingDx === 0) return
    const dx = pendingDx
    pendingDx = 0
    if (!isSameContext()) return
    const speed = options?.zoomSpeed?.() ?? 1
    const factor = Math.exp(dx * SCRUB_ZOOM_PER_PX * speed)
    options?.navigation?.move()
    editor.setZoomAroundPoint(editor.state.zoom * factor, start.sx, start.sy)
  }

  const scheduler =
    typeof requestAnimationFrame === 'function' ? createRafScheduler(flushScrub) : null

  setDrag({
    type: 'zoom',
    update(point, alt) {
      if (!isSameContext()) {
        scheduler?.cancel()
        pendingDx = 0
        return
      }
      end = point
      zoomOut = alt
      const wasDragged = dragged
      dragged ||= isPastPointerDragThreshold(start.sx, start.sy, point.sx, point.sy)
      if (!dragged) return
      if (!scrubby) {
        editor.setMarquee(boxBetween(start, end))
        return
      }
      if (!wasDragged) editor.setHoveredNode(null)
      const dx = point.sx - lastSx
      lastSx = point.sx
      if (dx === 0) return
      // Flush before reversing direction so clamping at min/max zoom takes effect before zooming back.
      if (pendingDx !== 0 && Math.sign(dx) !== Math.sign(pendingDx)) {
        flushScrub()
      }
      pendingDx += dx
      if (scheduler) scheduler.schedule()
      else flushScrub()
    },
    alt(held) {
      zoomOut = held
    },
    commit() {
      scheduler?.cancel()
      editor.setMarquee(null)
      if (!isSameContext()) {
        pendingDx = 0
        if (scrubby && dragged) options?.navigation?.end()
        return
      }
      if (!dragged) {
        const { zoom } = editor.state
        const level = zoomOut ? zoom / ZOOM_TOOL_STEP : zoom * ZOOM_TOOL_STEP
        editor.setZoomAroundPoint(level, start.sx, start.sy)
        return
      }
      if (scrubby) {
        flushScrub()
        options?.navigation?.end()
        return
      }
      const { zoom } = editor.state
      const box = boxBetween(start, end)
      if (zoomOut) {
        editor.centerOn(box.x + box.width / 2, box.y + box.height / 2, zoom / ZOOM_TOOL_STEP)
        return
      }
      editor.zoomToBounds(box.x, box.y, box.x + box.width, box.y + box.height, {
        insets: NO_INSETS,
        chrome: NO_INSETS
      })
    },
    cancel() {
      scheduler?.cancel()
      pendingDx = 0
      editor.setMarquee(null)
      if (scrubby && dragged) {
        if (isSameContext()) {
          editor.setZoomAroundPoint(initialZoom, start.sx, start.sy)
          const dx = initialPanX - editor.state.panX
          const dy = initialPanY - editor.state.panY
          if (dx !== 0 || dy !== 0) editor.pan(dx, dy)
        }
        options?.navigation?.end()
      }
    }
  })
}
