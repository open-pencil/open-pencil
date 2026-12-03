import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { getNodeLocalMatrix } from '@open-pencil/scene-graph/coordinate'
import Matrix from '@open-pencil/scene-graph/matrix'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'
import { expectDefined } from '@open-pencil/test-support/assert'

import { motionAtPlayhead, motionProjectedNode } from '#core/geometry/motion'

const still = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }
const card = () =>
  createDefaultNode(() => 'card', 'RECTANGLE', { x: 40, y: 40, width: 120, height: 80 })
const centre = (node: ReturnType<typeof card>) =>
  Matrix.mapPoint(getNodeLocalMatrix(node), { x: node.width / 2, y: node.height / 2 })

describe('motionProjectedNode', () => {
  test('moves a layer by its motion', () => {
    const drawn = motionProjectedNode(card(), {
      fields: {},
      transform: { ...still, x: 30, y: -10 }
    })
    expect([drawn.x, drawn.y]).toEqual([70, 30])
  })

  test('turns and scales a layer about its centre', () => {
    const node = card()
    const drawn = motionProjectedNode(node, {
      fields: {},
      transform: { ...still, rotation: 90, scaleX: 2, scaleY: 0.5 }
    })
    expect(drawn.rotation).toBe(90)
    expect([drawn.width, drawn.height]).toEqual([240, 40])
    const [a, b] = [centre(node), centre(drawn)]
    expect(b.x).toBeCloseTo(a.x)
    expect(b.y).toBeCloseTo(a.y)
  })

  test('takes the fields the timeline gives it', () => {
    const drawn = motionProjectedNode(card(), { fields: { width: 160 }, transform: still })
    expect(drawn.width).toBe(160)
  })
})

describe('motionAtPlayhead', () => {
  test("draws a held layer's own fields changed by as much as its timeline changed them", () => {
    const graph = new SceneGraph()
    const page = expectDefined(graph.getPages()[0], 'page')
    const frame = graph.createNode('FRAME', page.id, {})
    const layer = graph.createNode('RECTANGLE', frame.id, { width: 130 })
    const view = motionAtPlayhead(graph, {
      frameId: frame.id,
      time: 0,
      sceneVersion: 0,
      held: {
        [layer.id]: {
          base: { width: 100 },
          fields: { width: 140 },
          transform: { ...still, x: 5 },
          grip: { x: 1, y: 0.5 }
        }
      }
    })
    expect(view.get(layer.id)?.fields.width).toBe(170)
    expect(view.get(layer.id)?.transform.x).toBe(5)
  })
})
