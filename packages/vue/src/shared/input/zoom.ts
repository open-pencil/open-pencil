import { NO_INSETS, type Editor } from '@open-pencil/core'
import type { Rect } from '@open-pencil/scene-graph/primitives'

import { isPastPointerDragThreshold } from '#vue/shared/input/drag-threshold'
import type { DragState } from '#vue/shared/input/types'

/** What a click of the zoom tool multiplies the zoom by, or divides it by with Alt, as in Figma. */
const ZOOM_TOOL_STEP = 2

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
 * about the point, or out with Alt; a drag shows a marquee and fills the whole canvas with its box,
 * or with Alt zooms out twice about the box's centre. The zoom changes only on release.
 */
export function startZoomDrag(
  start: ZoomPoint,
  altKey: boolean,
  editor: Editor,
  setDrag: (d: DragState) => void
) {
  let end = start
  let zoomOut = altKey
  let dragged = false
  setDrag({
    type: 'zoom',
    update(point, alt) {
      end = point
      zoomOut = alt
      dragged ||= isPastPointerDragThreshold(start.sx, start.sy, point.sx, point.sy)
      if (dragged) editor.setMarquee(boxBetween(start, end))
    },
    alt(held) {
      zoomOut = held
    },
    commit() {
      editor.setMarquee(null)
      const { zoom } = editor.state
      if (!dragged) {
        const level = zoomOut ? zoom / ZOOM_TOOL_STEP : zoom * ZOOM_TOOL_STEP
        editor.setZoomAroundPoint(level, start.sx, start.sy)
        return
      }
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
      editor.setMarquee(null)
    }
  })
}
