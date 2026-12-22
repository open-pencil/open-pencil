import { describe, expect, test } from 'bun:test'

import { FigBlobTable, nodeChangeToProps, sceneNodeToKiwi } from '#fig/node-change/index'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

function serialize(overrides: Partial<SceneNode>) {
  const graph = new SceneGraph()
  const node = graph.createNode('RECTANGLE', graph.getPages()[0].id, overrides)
  const guid = { sessionID: 1, localID: 1 }
  return sceneNodeToKiwi(node, guid, 0, { value: 2 }, graph, new FigBlobTable())[0]
}

// Figma keeps a skew in the layer's transform, both axes at a length of one.
describe('a skew in a .fig transform', () => {
  test('is read from the transform Figma writes', () => {
    const change = {
      type: 'RECTANGLE',
      size: { x: 100, y: 60 },
      transform: { m00: 1, m01: 0.5, m02: 5000, m10: 0, m11: Math.fround(0.8660254), m12: 5000 }
    } as NodeChange
    const props = nodeChangeToProps(change, [])
    expect(props.skew).toBeCloseTo(30, 4)
    expect(props.rotation).toBe(0)
    const { transform } = serialize({ ...props })
    expect(transform?.m01).toBeCloseTo(0.5, 6)
    expect(transform?.m11).toBeCloseTo(0.8660254, 6)
    expect(transform?.m02).toBeCloseTo(5000, 6)
    expect(transform?.m12).toBeCloseTo(5000, 6)
  })

  test('is kept on a turned and mirrored layer', () => {
    const placed = { x: 10, y: 20, width: 100, height: 60, rotation: -40, skew: 25, flipX: true }
    const change = serialize(placed)
    const props = nodeChangeToProps(change, [])
    expect(props.skew).toBeCloseTo(25, 6)
    expect(props.rotation).toBeCloseTo(-40, 6)
    expect(props).toMatchObject({ flipX: true, flipY: false })
    expect(props.x).toBeCloseTo(10, 6)
    expect(props.y).toBeCloseTo(20, 6)
  })
})
