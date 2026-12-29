import { GeometryCommand } from '@open-pencil/scene-graph/geometry'
import type { Rect } from '@open-pencil/scene-graph/primitives'

/** The path commands of an outline around a box, as Figma saves one. */
export function boxOutline({ x, y, width, height }: Rect): Uint8Array {
  const corners = [
    [x, y],
    [x + width, y],
    [x + width, y + height],
    [x, y + height]
  ]
  const bytes = new Uint8Array(corners.length * 9 + 1)
  const view = new DataView(bytes.buffer)
  for (const [index, [cornerX, cornerY]] of corners.entries()) {
    view.setUint8(index * 9, index === 0 ? GeometryCommand.MOVE : GeometryCommand.LINE)
    view.setFloat32(index * 9 + 1, cornerX, true)
    view.setFloat32(index * 9 + 5, cornerY, true)
  }
  return bytes
}
