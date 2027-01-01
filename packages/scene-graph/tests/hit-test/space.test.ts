import { expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import type { Transform3d } from '@open-pencil/scene-graph/transform3d'
import { solid } from '@open-pencil/test-support/paints'

const turned = (fields: Partial<Extract<Transform3d, { type: 'FIXED_ORDER' }>>): Transform3d => ({
  type: 'FIXED_ORDER',
  translateZ: 0,
  rotateX: 0,
  rotateY: 0,
  rotateZ: 0,
  backfaceVisible: true,
  visible: true,
  ...fields
})
const SPACE = { perspective: -1, perspectiveOrigin: null, preserve3d: true, visible: true }

/** A 200 × 180 frame whose layers share its space, without perspective. */
function space(fields: Partial<SceneNode> = {}) {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const box = { name: 'space', width: 200, height: 180, fills: [solid(1, 1, 1)], scene3d: SPACE }
  const root = graph.createNode('FRAME', pageId, { ...box, ...fields })
  const layer = (name: string, parent: SceneNode, placed: Partial<SceneNode>) =>
    graph.createNode(placed.scene3d ? 'FRAME' : 'RECTANGLE', parent.id, {
      name,
      x: 40,
      y: 40,
      width: 120,
      height: 100,
      fills: [solid(1, 0, 0)],
      ...placed
    })
  const hit = (x: number, y: number) => graph.hitTestDeep(x, y)?.name
  return { graph, root, layer, hit }
}

test('the nearest layer is hit, whichever was painted last', () => {
  const { root, layer, hit } = space()
  layer('near', root, { transform3d: turned({ translateZ: 60 }) })
  layer('far', root, { transform3d: turned({ translateZ: 20 }) })
  expect(hit(100, 90)).toBe('near')
})

test('layers that cross are each hit on their nearer side', () => {
  const { root, layer, hit } = space()
  layer('left', root, { transform3d: turned({ rotateY: 40, translateZ: 60 }) })
  layer('right', root, { transform3d: turned({ rotateY: -40, translateZ: 60 }) })
  expect(hit(80, 90)).toBe('left')
  expect(hit(120, 90)).toBe('right')
})

test('the half of a layer behind its container is not hit through it, unless it has no fill', () => {
  const half = { transform3d: turned({ rotateY: 50 }) }
  const filled = space()
  filled.layer('half', filled.root, half)
  expect([filled.hit(80, 90), filled.hit(120, 90)]).toEqual(['half', 'space'])
  const clear = space({ fills: [] })
  clear.layer('half', clear.root, half)
  expect([clear.hit(80, 90), clear.hit(120, 90)]).toEqual(['half', 'half'])
})

test('a layer of an inner space is hit among those of the outer one', () => {
  const { root, layer, hit } = space()
  const arm = layer('arm', root, { transform3d: turned({ translateZ: 20 }), scene3d: SPACE })
  layer('raised', arm, { x: 0, y: 0, width: 60, transform3d: turned({ translateZ: 60 }) })
  layer('between', root, { transform3d: turned({ translateZ: 50 }) })
  expect(hit(60, 90)).toBe('raised')
  expect(hit(140, 90)).toBe('between')
})

test('layers of an edge-on container are hit, and a locked one passes its layers by', () => {
  const { graph, root, layer, hit } = space()
  const edge = layer('edge', root, {
    transform3d: turned({ rotateY: 90, translateZ: 80 }),
    scene3d: SPACE
  })
  layer('door', edge, { x: 0, y: 0, transform3d: turned({ rotateY: -90 }) })
  expect(hit(60, 90)).toBe('door')
  graph.updateNode(edge.id, { locked: true })
  expect(hit(60, 90)).toBe('space')
})
