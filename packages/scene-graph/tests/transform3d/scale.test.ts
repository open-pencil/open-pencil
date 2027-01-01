import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { scaleNodeChanges } from '@open-pencil/scene-graph/scaling'
import type { Scene3d, Transform3d } from '@open-pencil/scene-graph/transform3d'

const settings = { backfaceVisible: true, visible: true }

/** What a frame with these fields takes at twice its size. */
function doubled(fields: { transform3d?: Transform3d; scene3d?: Scene3d }) {
  const graph = new SceneGraph()
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    ...fields,
    transformOrigin: { x: { unit: 'PIXELS', value: 10 }, y: { unit: 'PERCENT', value: 25 } }
  })
  return scaleNodeChanges(frame, 2, false)
}

// Measured with `rescale(2)` in Figma (desktop, live).
test('scaling a layer moves it in depth as far again, and keeps its turns', () => {
  const turn = { type: 'FIXED_ORDER', rotateX: 10, rotateY: 20, rotateZ: 30, ...settings } as const
  expect(doubled({ transform3d: { ...turn, translateZ: 40 } })).toMatchObject({
    transform3d: { ...turn, translateZ: 80 },
    transformOrigin: { x: { unit: 'PIXELS', value: 20 }, y: { unit: 'PERCENT', value: 25 } }
  })
})

test('scaling a container moves its viewer back, and leaves one without perspective alone', () => {
  const scene: Scene3d = {
    perspective: 400,
    perspectiveOrigin: { x: { unit: 'PIXELS', value: 5 }, y: { unit: 'PERCENT', value: 0 } },
    preserve3d: true,
    visible: true
  }
  expect(doubled({ scene3d: scene }).scene3d).toEqual({
    ...scene,
    perspective: 800,
    perspectiveOrigin: { x: { unit: 'PIXELS', value: 10 }, y: { unit: 'PERCENT', value: 0 } }
  })
  expect(doubled({ scene3d: { ...scene, perspective: -1 } }).scene3d?.perspective).toBe(-1)
})

test('a scaled matrix draws every point of the scaled layer at twice its place', () => {
  const matrix = [1, 2, 3, 40, 5, 6, 7, 80, 9, 10, 11, 120, 0.01, 0.02, 0.03, 1]
  const transform3d: Transform3d = {
    type: 'FREEFORM',
    functions: [{ type: 'MATRIX_3D', matrix }],
    ...settings
  }
  const scaled = doubled({ transform3d }).transform3d
  if (scaled?.type !== 'FREEFORM' || scaled.functions[0].type !== 'MATRIX_3D')
    throw new Error('The transform changed its type')
  const place = (cells: number[], point: number[]) => {
    const row = (at: number) =>
      [...point, 1].reduce((sum, value, column) => sum + cells[at * 4 + column] * value, 0)
    return [0, 1, 2].map((axis) => row(axis) / row(3))
  }
  const point = [30, 20, 0]
  const before = place(matrix, point)
  const after = place(
    scaled.functions[0].matrix,
    point.map((value) => value * 2)
  )
  for (const [axis, value] of after.entries()) expect(value).toBeCloseTo(before[axis] * 2, 9)
})
