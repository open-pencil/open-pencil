import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import {
  collectResizeDescendants,
  computeConstrainedResizeChanges
} from '@open-pencil/scene-graph/resize'

describe('a boolean whose result reaches past its operands, moved by a resize', () => {
  const pinnedRight = { horizontalConstraint: 'MAX', verticalConstraint: 'MIN' } as const
  const stroke = {
    type: 'SOLID',
    color: { r: 0, g: 0, b: 0, a: 1 },
    opacity: 1,
    visible: true,
    weight: 6,
    align: 'OUTSIDE'
  } as const

  function union(box: Rect) {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 200, height: 100 })
    const boolean = graph.createNode('BOOLEAN_OPERATION', frame.id, {
      ...box,
      booleanOperation: 'UNION'
    })
    const widened = () => {
      const originals = collectResizeDescendants(graph, frame.id)
      if (!originals) throw new Error('Expected the boolean')
      const changes = computeConstrainedResizeChanges(
        graph,
        frame.id,
        { width: 200, height: 100 },
        { width: 300, height: 100 },
        originals
      )
      return changes.get(boolean.id)
    }
    return { graph, boolean, widened }
  }

  test('moves the box an outside stroke widens', () => {
    const { graph, boolean, widened } = union({ x: 94, y: 14, width: 66, height: 56 })
    graph.createNode('RECTANGLE', boolean.id, {
      x: 6,
      y: 6,
      width: 40,
      height: 40,
      strokes: [stroke],
      ...pinnedRight
    })
    graph.createNode('RECTANGLE', boolean.id, {
      x: 26,
      y: 16,
      width: 40,
      height: 40,
      ...pinnedRight
    })
    expect(widened()).toEqual({ x: 194, y: 14, width: 66, height: 56 })
  })

  test("moves the box a line's stroke widens", () => {
    const { graph, boolean, widened } = union({ x: 100, y: 14, width: 60, height: 56 })
    graph.createNode('LINE', boolean.id, {
      y: 6,
      width: 60,
      height: 0,
      strokes: [{ ...stroke, align: 'CENTER' }],
      ...pinnedRight
    })
    graph.createNode('RECTANGLE', boolean.id, {
      x: 20,
      y: 16,
      width: 40,
      height: 40,
      ...pinnedRight
    })
    expect(widened()).toEqual({ x: 200, y: 14, width: 60, height: 56 })
  })

  test('moves the box a frame operand reaches with a layer outside it', () => {
    const { graph, boolean, widened } = union({ x: 100, y: 20, width: 60, height: 50 })
    const operand = graph.createNode('FRAME', boolean.id, {
      y: 10,
      width: 40,
      height: 30,
      clipsContent: false,
      ...pinnedRight
    })
    graph.createNode('RECTANGLE', operand.id, { y: -10, width: 40, height: 40 })
    graph.createNode('RECTANGLE', boolean.id, {
      x: 20,
      y: 10,
      width: 40,
      height: 40,
      ...pinnedRight
    })
    expect(widened()).toEqual({ x: 200, y: 20, width: 60, height: 50 })
  })
})

describe('a boolean whose group operand keeps its box while its layers move apart', () => {
  test('fits its operands rather than moving its box', () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 200, height: 100 })
    const boolean = graph.createNode('BOOLEAN_OPERATION', frame.id, {
      x: 60,
      y: 20,
      width: 30,
      height: 40,
      booleanOperation: 'SUBTRACT'
    })
    const centred = { horizontalConstraint: 'CENTER', verticalConstraint: 'MIN' } as const
    graph.createNode('RECTANGLE', boolean.id, { x: -20, width: 60, height: 40, ...centred })
    const cutters = graph.createNode('GROUP', boolean.id, { x: -60, width: 100, height: 40 })
    graph.createNode('RECTANGLE', cutters.id, { width: 10, height: 40, ...centred })
    graph.createNode('RECTANGLE', cutters.id, {
      x: 40,
      width: 20,
      height: 40,
      horizontalConstraint: 'MAX',
      verticalConstraint: 'MIN'
    })
    graph.createNode('RECTANGLE', cutters.id, { x: 90, width: 10, height: 40, ...centred })
    const originals = collectResizeDescendants(graph, frame.id)
    if (!originals) throw new Error('Expected the boolean')
    const changes = computeConstrainedResizeChanges(
      graph,
      frame.id,
      { width: 200, height: 100 },
      { width: 220, height: 100 },
      originals
    )
    expect(changes.get(boolean.id)).toMatchObject({ x: 10, width: 100 })
  })

  test('moves its box when only a hidden layer of the group moves apart', () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, { width: 200, height: 100 })
    const boolean = graph.createNode('BOOLEAN_OPERATION', frame.id, {
      x: 40,
      y: 20,
      width: 50,
      height: 40,
      booleanOperation: 'SUBTRACT'
    })
    const centred = { horizontalConstraint: 'CENTER', verticalConstraint: 'MIN' } as const
    graph.createNode('RECTANGLE', boolean.id, { width: 60, height: 40, ...centred })
    const cutters = graph.createNode('GROUP', boolean.id, { x: -40, width: 100, height: 40 })
    graph.createNode('RECTANGLE', cutters.id, { width: 10, height: 40, ...centred })
    graph.createNode('RECTANGLE', cutters.id, {
      x: 40,
      width: 20,
      height: 40,
      visible: false,
      horizontalConstraint: 'MAX',
      verticalConstraint: 'MIN'
    })
    graph.createNode('RECTANGLE', cutters.id, { x: 90, width: 10, height: 40, ...centred })
    const originals = collectResizeDescendants(graph, frame.id)
    if (!originals) throw new Error('Expected the boolean')
    const changes = computeConstrainedResizeChanges(
      graph,
      frame.id,
      { width: 200, height: 100 },
      { width: 220, height: 100 },
      originals
    )
    expect(changes.get(boolean.id)).toMatchObject({ x: 50, width: 50 })
  })
})
