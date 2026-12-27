import { afterAll, describe, expect, test } from 'bun:test'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { fitEnclosingGroups } from '@open-pencil/scene-graph/group-bounds'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import {
  collectResizeDescendants,
  computeConstrainedResizeChanges
} from '@open-pencil/scene-graph/resize'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'

import { groupFitOptions } from '#core/canvas/boolean'

const ck = await getCanvasKit()
const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(1, 1)))
afterAll(() => renderer.destroy())

const box = (rect: Rect) =>
  [rect.x, rect.y, rect.width, rect.height].map((value) => Math.round(value * 1000) / 1000)

const pinnedRight = { horizontalConstraint: 'MAX', verticalConstraint: 'MIN' } as const
const stroke = {
  type: 'SOLID',
  color: { r: 0, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true,
  weight: 6,
  align: 'OUTSIDE'
} as const

function measuredUnionWidenedWithoutRenderer(
  addOperands: (graph: SceneGraph, booleanId: string) => void,
  saveStale?: (graph: SceneGraph, boolean: SceneNode) => void
) {
  const graph = new SceneGraph()
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 200, height: 100 })
  const boolean = graph.createNode('BOOLEAN_OPERATION', frame.id, {
    x: 100,
    y: 20,
    width: 60,
    height: 50,
    booleanOperation: 'UNION'
  })
  addOperands(graph, boolean.id)
  graph.createNode('RECTANGLE', boolean.id, { x: 20, y: 10, width: 40, height: 40, ...pinnedRight })
  fitEnclosingGroups(graph, [boolean.id], groupFitOptions(renderer, graph))
  const measured = getNodeOrThrow(graph, boolean.id)
  const right = box({ ...measured, x: measured.x + 100 })
  saveStale?.(graph, getNodeOrThrow(graph, boolean.id))
  const changes = computeConstrainedResizeChanges(
    graph,
    frame.id,
    { width: 200, height: 100 },
    { width: 300, height: 100 },
    expectDefined(collectResizeDescendants(graph, frame.id) ?? undefined)
  )
  const planned = { ...getNodeOrThrow(graph, boolean.id), ...changes.get(boolean.id) }
  return { planned: box(planned), right }
}

const thirtyWider = (graph: SceneGraph, boolean: SceneNode) =>
  graph.updateNode(boolean.id, { width: boolean.width + 30 })

describe('a boolean whose operands a resize only moves', () => {
  test('moves the box a rotated operand reaches with its stroke', () => {
    for (const operandStroke of [stroke, { ...stroke, align: 'CENTER', weight: 10 } as const]) {
      const { planned, right } = measuredUnionWidenedWithoutRenderer((graph, id) => {
        graph.createNode('RECTANGLE', id, {
          x: 20,
          width: 30,
          height: 30,
          rotation: 45,
          strokes: [operandStroke],
          ...pinnedRight
        })
      })
      expect(planned).toEqual(right)
    }
  })

  test('moves the box a stroke reaches by its own weight on a rectangle with sides', () => {
    const { planned, right } = measuredUnionWidenedWithoutRenderer((graph, id) => {
      graph.createNode('RECTANGLE', id, {
        width: 40,
        height: 40,
        strokes: [{ ...stroke, weight: 10 }],
        independentStrokeWeights: true,
        borderTopWeight: 2,
        borderRightWeight: 2,
        borderBottomWeight: 2,
        borderLeftWeight: 2,
        ...pinnedRight
      })
    })
    expect(planned).toEqual(right)
  })

  test('fits a box saved too wide when an operand is a boolean or a group', () => {
    for (const type of ['BOOLEAN_OPERATION', 'GROUP'] as const) {
      const { planned, right } = measuredUnionWidenedWithoutRenderer((graph, id) => {
        const container = graph.createNode(type, id, { width: 40, height: 40, ...pinnedRight })
        graph.createNode('RECTANGLE', container.id, { width: 40, height: 40, ...pinnedRight })
      }, thirtyWider)
      expect([type, planned]).toEqual([type, right])
    }
  })
})
