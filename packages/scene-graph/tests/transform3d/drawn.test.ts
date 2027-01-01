import { expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { transformedRectBounds } from '@open-pencil/scene-graph/geometry'
import Matrix from '@open-pencil/scene-graph/matrix'
import { drawnPlace, type Scene3d, type Transform3d } from '@open-pencil/scene-graph/transform3d'

const settings = { backfaceVisible: true, visible: true }
const still = { type: 'FIXED_ORDER', translateZ: 0, rotateX: 0, rotateY: 0, rotateZ: 0 } as const
const scene: Scene3d = {
  perspective: 200,
  perspectiveOrigin: null,
  preserve3d: false,
  visible: true
}

/** Where a 100 × 100 layer at 50, 50 in a 200 × 200 frame is drawn. */
function placed(layer: Partial<SceneNode>, scene3d: Scene3d | null = scene) {
  const graph = new SceneGraph()
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 200,
    height: 200,
    scene3d
  })
  return drawnPlace(
    graph,
    graph.createNode('RECTANGLE', frame.id, { x: 50, y: 50, width: 100, height: 100, ...layer })
  )
}

const box = ({ matrix }: ReturnType<typeof placed>) =>
  transformedRectBounds(matrix, { x: 0, y: 0, width: 100, height: 100 })

test('a layer moved halfway to the viewer is drawn twice as large, from where the viewer looks', () => {
  const transform3d: Transform3d = { ...still, ...settings, translateZ: 100 }
  expect(box(placed({ transform3d }))).toEqual({ minX: 0, minY: 0, maxX: 200, maxY: 200 })
  const perspectiveOrigin = {
    x: { unit: 'PERCENT', value: 25 },
    y: { unit: 'PIXELS', value: 50 }
  } as const
  const cornered = placed({ transform3d }, { ...scene, perspectiveOrigin })
  expect(box(cornered)).toEqual({ minX: 50, minY: 50, maxX: 250, maxY: 250 })
  const off = placed({ transform3d }, { ...scene, visible: false })
  expect(box(off)).toEqual({ minX: 50, minY: 50, maxX: 150, maxY: 150 })
})

test('functions in any order draw as CSS applies them', () => {
  const fixed = placed({
    transform3d: { ...still, ...settings, translateZ: 20, rotateX: 10, rotateY: 30, rotateZ: 40 }
  })
  const listed = placed({
    transform3d: {
      type: 'FREEFORM',
      ...settings,
      functions: [
        { type: 'TRANSLATE_Z', offset: 20 },
        { type: 'ROTATE_X', angle: 10 },
        { type: 'ROTATE_Y', angle: 30 },
        { type: 'ROTATE_Z', angle: 40 }
      ]
    }
  })
  expect(listed.matrix).toEqual(fixed.matrix)
  const own = placed(
    {
      transform3d: {
        type: 'FREEFORM',
        ...settings,
        functions: [
          { type: 'PERSPECTIVE', distance: 200 },
          { type: 'MATRIX_3D', matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 100, 0, 0, 0, 1] }
        ]
      }
    },
    null
  )
  expect(box(own)).toEqual({ minX: 0, minY: 0, maxX: 200, maxY: 200 })
})

test('the part of a layer past the viewer is left out of its bounds', () => {
  const transform3d: Transform3d = { ...still, ...settings, rotateY: 80, translateZ: 180 }
  const { matrix } = placed({ transform3d })
  const bounds = transformedRectBounds(matrix, { x: 0, y: 0, width: 100, height: 100 })
  const right = Matrix.mapPoint(matrix, { x: 100, y: 0 })
  expect(bounds.maxX).toBeCloseTo(right.x, 6)
  expect(bounds.minX).toBeLessThan(-1000)
  const behind: Transform3d = { ...still, ...settings, translateZ: 300 }
  expect(box(placed({ transform3d: behind })).minX).toBe(Infinity)
})

test('a mirrored layer shows its front, and its back once it turns away', () => {
  const shows = (rotateY: number, flipX: boolean) =>
    placed({ flipX, transform3d: { ...still, ...settings, rotateY, backfaceVisible: false } }).shows
  expect([shows(30, false), shows(30, true)]).toEqual([true, true])
  expect([shows(150, false), shows(150, true), shows(90, false)]).toEqual([false, false, false])
})
