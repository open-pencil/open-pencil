import { encodePathCommandsBlob } from '#fig/node-change/path/commands'

import type { Rect } from '@open-pencil/scene-graph/primitives'

/** The path commands of an outline around a box, as Figma saves one. */
export function boxOutline({ x, y, width, height }: Rect): Uint8Array {
  // The encoder takes a font's axes, whose y points up.
  const [top, bottom] = [-y, -(y + height)]
  return encodePathCommandsBlob([
    { type: 'M', x, y: top },
    { type: 'L', x: x + width, y: top },
    { type: 'L', x: x + width, y: bottom },
    { type: 'L', x, y: bottom },
    { type: 'Z' }
  ])
}
