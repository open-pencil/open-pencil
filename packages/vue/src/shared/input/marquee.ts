import type { Rect } from '@open-pencil/scene-graph/primitives'

/** The box a marquee spans from where it started to the pointer, whichever way it is dragged. */
export function marqueeRect(
  start: { startX: number; startY: number },
  cx: number,
  cy: number
): Rect {
  return {
    x: Math.min(start.startX, cx),
    y: Math.min(start.startY, cy),
    width: Math.abs(cx - start.startX),
    height: Math.abs(cy - start.startY)
  }
}
