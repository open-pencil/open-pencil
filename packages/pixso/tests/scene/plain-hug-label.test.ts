import { expect, test } from 'bun:test'

import { roundedBox } from '#pixso/scene/plain-hug-label/contour.ts'

import { GeometryCommand as G } from '@open-pencil/scene-graph/geometry'

function badgeContour(topEdge = 0) {
  // 6 x 4 badge, radius 1; start on the top edge rather than at the left corner.
  const commands = [
    [G.MOVE, 1, 0],
    [G.LINE, 5, topEdge],
    [G.CUBIC, 5.55228475, 0, 6, 0.44771525, 6, 1],
    [G.LINE, 6, 3],
    [G.CUBIC, 6, 3.55228475, 5.55228475, 4, 5, 4],
    [G.LINE, 1, 4],
    [G.CUBIC, 0.44771525, 4, 0, 3.55228475, 0, 3],
    [G.LINE, 0, 1],
    [G.CUBIC, 0, 0.44771525, 0.44771525, 0, 1, 0],
    [G.CLOSE]
  ]
  const bytes = new Uint8Array(commands.reduce((size, row) => size + 1 + (row.length - 1) * 4, 0))
  const view = new DataView(bytes.buffer)
  let offset = 0
  for (const [command, ...coords] of commands) {
    view.setUint8(offset++, command)
    for (const value of coords) {
      view.setFloat32(offset, value, true)
      offset += 4
    }
  }
  return [{ bytes }]
}

test('admits a shifted start on the same badge contour but rejects a displaced edge', () => {
  const geometry = [{ blobIndex: 0, windingRule: 'ODD' }]
  expect(roundedBox(geometry, badgeContour(), 6, 4, 1)).toBe(true)
  expect(roundedBox(geometry, badgeContour(0.25), 6, 4, 1)).toBe(false)
})
