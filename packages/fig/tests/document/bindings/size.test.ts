import { expect, test } from 'bun:test'

import { applyDocumentLayoutBindings } from '#fig/document/bindings/layout'

import { SceneGraph } from '@open-pencil/scene-graph'

function boundFrame(savedWidth: number, boundWidth: number) {
  const graph = new SceneGraph()
  const collection = graph.createCollection('Sizes')
  const variable = graph.createVariable('Width', 'FLOAT', collection.id, boundWidth)
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: savedWidth,
    height: 24,
    boundVariables: { width: variable.id }
  })
  const edge = graph.createNode('RECTANGLE', frame.id, {
    x: savedWidth - 10,
    width: 10,
    height: 24,
    horizontalConstraint: 'MAX'
  })
  applyDocumentLayoutBindings(graph, new Set(), [frame])
  return { frame, edge }
}

test('a bound width that resizes a layer keeps a right-pinned child at its right edge', () => {
  const { frame, edge } = boundFrame(64, 90)
  expect(frame.width).toBe(90)
  expect(edge.x).toBe(80)
})

test('a bound width within float noise of the saved one leaves the children where they are', () => {
  const { frame, edge } = boundFrame(62.4999, 62.50000001)
  expect(frame.width).toBe(62.50000001)
  expect(edge.x).toBe(62.4999 - 10)
})
