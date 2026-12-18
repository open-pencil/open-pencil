import { paragraphIndexAt } from '@open-pencil/scene-graph/text'

import type { TextLayout } from '#core/canvas/text/layout'
import type { TextLayoutMarker } from '#core/canvas/text/layout/types'
import { CHECKBOX_HIT_ROOM, CHECKBOX_SIZE } from '#core/text/checkbox'

/**
 * The paragraph of `text` whose checklist box `layout` draws at `x, y`, in the layout's own space,
 * with a little room around the box for a pointer; null where there is none.
 */
export function checklistBoxIn(
  layout: TextLayout,
  text: string,
  x: number,
  y: number
): number | null {
  const lines = layout.getLineMetrics()
  const boxes = layout.getMarkers().filter((marker) => marker.kind === 'checkbox')
  const hits = (marker: TextLayoutMarker, room: number) => {
    const size = CHECKBOX_SIZE * marker.em
    const pad = size * room
    return (
      x >= marker.x - pad &&
      x <= marker.x + size + pad &&
      y >= marker.y - size - pad &&
      y <= marker.y + pad
    )
  }
  // A box drawn under the pointer wins over the room around a neighbour's, as lines can be tight.
  const marker =
    boxes.find((box) => hits(box, 0)) ?? boxes.find((box) => hits(box, CHECKBOX_HIT_ROOM))
  const start = marker ? lines.at(marker.lineNumber)?.startIndex : undefined
  return start === undefined ? null : paragraphIndexAt(text, start)
}
