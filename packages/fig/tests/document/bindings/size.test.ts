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

function flatFrameWithBoundHeight(boundHeight: number) {
  const graph = new SceneGraph()
  const collection = graph.createCollection('Sizes')
  const variable = graph.createVariable('Height', 'FLOAT', collection.id, boundHeight)
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 0,
    height: 100,
    boundVariables: { height: variable.id }
  })
  const bottom = graph.createNode('RECTANGLE', frame.id, {
    y: 90,
    width: 10,
    height: 10,
    verticalConstraint: 'MAX'
  })
  const scaled = graph.createNode('RECTANGLE', frame.id, {
    y: 20,
    width: 10,
    height: 10,
    horizontalConstraint: 'SCALE',
    verticalConstraint: 'SCALE'
  })
  applyDocumentLayoutBindings(graph, new Set(), [frame])
  return { frame, bottom, scaled }
}

test('a bound height places the children of a layer with no width', () => {
  const { frame, bottom, scaled } = flatFrameWithBoundHeight(200)
  expect(frame.height).toBe(200)
  expect(bottom.y).toBe(190)
  expect(scaled).toMatchObject({ x: 0, y: 40, width: 10, height: 20 })
})

test('a bound width that grows a layer from no width keeps its scaled children finite', () => {
  const graph = new SceneGraph()
  const collection = graph.createCollection('Sizes')
  const variable = graph.createVariable('Width', 'FLOAT', collection.id, 40)
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 0,
    height: 24,
    boundVariables: { width: variable.id }
  })
  const scaled = graph.createNode('RECTANGLE', frame.id, {
    width: 0,
    height: 24,
    horizontalConstraint: 'SCALE'
  })
  applyDocumentLayoutBindings(graph, new Set(), [frame])
  expect(frame.width).toBe(40)
  expect(scaled).toMatchObject({ x: 0, y: 0, width: 0, height: 24 })
})
