import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import type { Transform3d } from '@open-pencil/scene-graph/transform3d'
import { solid } from '@open-pencil/test-support/paints'

const turned = (rotateY: number, backfaceVisible = true): Transform3d => ({
  type: 'FIXED_ORDER',
  translateZ: 0,
  rotateX: 0,
  rotateY,
  rotateZ: 0,
  backfaceVisible,
  visible: true
})

/** A 200 × 120 card at 100, 90 in a 400 × 300 frame seen from 500 px. */
function card(fields: Partial<SceneNode>) {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const frame = graph.createNode('FRAME', pageId, {
    width: 400,
    height: 300,
    fills: [],
    scene3d: { perspective: 500, perspectiveOrigin: null, preserve3d: false, visible: true }
  })
  const layer = graph.createNode('FRAME', frame.id, {
    name: 'card',
    x: 100,
    y: 90,
    width: 200,
    height: 120,
    fills: [solid(1, 1, 1)],
    ...fields
  })
  const hit = (x: number, y: number) => graph.hitTestDeep(x, y)?.name
  return { graph, pageId, layer, hit }
}

describe('a layer with a 3D transform', () => {
  // Figma draws the card turned 50° from x 124 to 256, 142 high at its near left edge.
  test('is hit where it is drawn', () => {
    const { hit } = card({ transform3d: turned(50) })
    expect(hit(110, 150)).toBeUndefined()
    expect(hit(128, 150)).toBe('card')
    expect(hit(128, 83)).toBe('card')
    expect(hit(250, 95)).toBeUndefined()
    expect(hit(250, 150)).toBe('card')
    expect(hit(260, 150)).toBeUndefined()
  })

  test('takes the layers inside it along', () => {
    const { graph, layer, hit } = card({ transform3d: turned(50) })
    graph.createNode('RECTANGLE', layer.id, {
      name: 'dot',
      x: 150,
      y: 70,
      width: 40,
      height: 40,
      fills: [solid(1, 0, 0)]
    })
    expect(hit(240, 175)).toBe('dot')
    expect(hit(280, 180)).toBeUndefined()
  })

  test('is missed while its back is hidden, edge-on, or behind the viewer', () => {
    expect(card({ transform3d: turned(180, false) }).hit(200, 150)).toBeUndefined()
    expect(card({ transform3d: turned(180) }).hit(200, 150)).toBe('card')
    expect(card({ transform3d: turned(90) }).hit(200, 150)).toBeUndefined()
    const behind = { ...turned(0), translateZ: 600 } as Transform3d
    expect(card({ transform3d: behind }).hit(200, 150)).toBeUndefined()
  })

  test('takes a drop, and follows a turn added or taken away later', () => {
    const { graph, pageId, layer, hit } = card({})
    expect(hit(110, 150)).toBe('card')
    graph.updateNode(layer.id, { transform3d: turned(50) })
    expect(hit(110, 150)).toBeUndefined()
    expect(graph.hitTestDropTarget(128, 83, new Set(), pageId)?.name).toBe('card')
    graph.updateNode(layer.id, { transform3d: null })
    expect(hit(110, 150)).toBe('card')
  })
})
