import { paragraphIndexAt } from '@open-pencil/scene-graph/text'

import type { TextLayout } from '#core/canvas/text/layout'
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
  for (const marker of layout.getMarkers()) {
    if (marker.kind !== 'checkbox') continue
    const size = CHECKBOX_SIZE * marker.em
    const room = size * CHECKBOX_HIT_ROOM
    const inside =
      x >= marker.x - room &&
      x <= marker.x + size + room &&
      y >= marker.y - size - room &&
      y <= marker.y + room
    const start = lines.at(marker.lineNumber)?.startIndex
    if (inside && start !== undefined) return paragraphIndexAt(text, start)
  }
  return null
}
