import { expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import {
  boundEndpoint,
  connectorEndIds,
  connectorsAffectedBy,
  createConnector,
  freeEndpoint,
  layoutConnector,
  resolvedEnd
} from '@open-pencil/scene-graph/connectors'
import { rescaleNodeTree } from '@open-pencil/scene-graph/scaling'
import { expectDefined } from '@open-pencil/test-support/assert'

/** A component with a connector between two boxes in it, placed away from the page's corner. */
function joinedComponent() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const component = graph.createNode('COMPONENT', page, { x: 50, y: 50, width: 500, height: 100 })
  const from = graph.createNode('RECTANGLE', component.id, { width: 100, height: 100 })
  const to = graph.createNode('RECTANGLE', component.id, { x: 400, width: 100, height: 100 })
  const connector = createConnector(graph, component.id, {
    start: boundEndpoint(from.id),
    end: boundEndpoint(to.id)
  })
  layoutConnector(graph, connector)
  return { graph, page, component, from, to, connector }
}

const childrenOf = (graph: SceneGraph, parent: SceneNode) => graph.getChildren(parent.id)
const box = ({ x, y, width, height }: SceneNode) => [x, y, width, height]

test("a connector in an instance follows the instance's copies of the layers it joins", () => {
  const { graph, page, component, to, connector } = joinedComponent()
  const instance = expectDefined(graph.createInstance(component.id, page, { x: 1000, y: 700 }))
  const [fromCopy, toCopy, copy] = childrenOf(graph, instance)
  expect(connectorEndIds(graph, copy)).toEqual([fromCopy.id, toCopy.id])
  layoutConnector(graph, copy)
  expect(box(copy)).toEqual(box(connector))
  expect(connectorsAffectedBy(graph, new Set([toCopy.id]))).toEqual([copy])
  expect(connectorsAffectedBy(graph, new Set([to.id]))).toEqual([connector])
})

test('a connector in a nested instance follows the copies nearest to it', () => {
  const { graph, page, component } = joinedComponent()
  const outer = graph.createNode('COMPONENT', page, { x: 0, y: 900, width: 600, height: 400 })
  const nested = expectDefined(graph.createInstance(component.id, outer.id, { x: 20, y: 20 }))
  const beside = graph.createNode('RECTANGLE', outer.id, { y: 300, width: 50, height: 50 })
  const [nestedFrom] = childrenOf(graph, nested)
  createConnector(graph, outer.id, {
    start: boundEndpoint(nestedFrom.id),
    end: boundEndpoint(beside.id)
  })
  const instance = expectDefined(graph.createInstance(outer.id, page, { x: 1000, y: 900 }))
  const [nestedCopy, besideCopy, across] = childrenOf(graph, instance)
  const [from, to, inside] = childrenOf(graph, nestedCopy)
  expect(connectorEndIds(graph, inside)).toEqual([from.id, to.id])
  expect(connectorEndIds(graph, across)).toEqual([from.id, besideCopy.id])
})

test('a connector in an instance keeps an end on a layer outside its component', () => {
  const { graph, page, component, from } = joinedComponent()
  const outside = graph.createNode('RECTANGLE', page, { x: 900, width: 50, height: 50 })
  createConnector(graph, component.id, {
    start: boundEndpoint(from.id),
    end: boundEndpoint(outside.id)
  })
  const instance = expectDefined(graph.createInstance(component.id, page, { x: 1000, y: 700 }))
  const copies = childrenOf(graph, instance)
  expect(connectorEndIds(graph, copies[3])).toEqual([copies[0].id, outside.id])
})

test('a detached instance keeps its connectors on its own layers', () => {
  const { graph, page, component } = joinedComponent()
  const instance = expectDefined(graph.createInstance(component.id, page, { x: 1000, y: 700 }))
  graph.detachInstance(instance.id)
  const [from, to, connector] = childrenOf(graph, instance)
  expect(connector.connectorStart?.nodeId).toBe(from.id)
  expect(connector.connectorEnd?.nodeId).toBe(to.id)
})

test('a connector moved into another parent keeps its free ends where they are drawn', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const joined = graph.createNode('RECTANGLE', page, { x: 700, width: 50, height: 50 })
  const frame = graph.createNode('FRAME', page, { x: 100, y: 40, width: 500, height: 500 })
  const turned = graph.createNode('FRAME', page, { x: 300, width: 500, height: 500, rotation: 90 })
  const free = createConnector(graph, page, {
    start: freeEndpoint(150, 60),
    end: freeEndpoint(300, 200)
  })
  const bound = createConnector(graph, page, {
    start: freeEndpoint(150, 60),
    end: { ...boundEndpoint(joined.id, 'NONE'), position: { x: 5, y: 6 } }
  })
  const before = structuredClone([free.connectorStart, free.connectorEnd])
  graph.reparentNode(free.id, frame.id)
  graph.reparentNode(bound.id, frame.id)
  expect(free.connectorStart?.position).toEqual({ x: 50, y: 20 })
  expect(free.connectorEnd?.position).toEqual({ x: 200, y: 160 })
  expect(bound.connectorStart?.position).toEqual({ x: 50, y: 20 })
  expect(bound.connectorEnd).toMatchObject({ nodeId: joined.id, position: { x: 5, y: 6 } })
  graph.reparentNode(free.id, turned.id)
  graph.reparentNode(free.id, page)
  for (const [index, end] of [free.connectorStart, free.connectorEnd].entries()) {
    expect(end?.position.x).toBeCloseTo(before[index]?.position.x ?? Number.NaN)
    expect(end?.position.y).toBeCloseTo(before[index]?.position.y ?? Number.NaN)
  }
})

test("scaling a frame scales a connector's free ends and control points, and a shape's height", () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const frame = graph.createNode('FRAME', page, { x: 100, y: 40, width: 500, height: 500 })
  const connector = createConnector(graph, frame.id, {
    start: freeEndpoint(10, 20),
    end: freeEndpoint(110, 220)
  })
  graph.updateNode(connector.id, {
    connectorControlPoints: [{ position: { x: 50, y: 0 }, direction: 'VERTICAL' }],
    connectorCurveHandles: [
      { x: 1, y: 2 },
      { x: 3, y: 4 }
    ]
  })
  const shape = graph.createNode('SHAPE_WITH_TEXT', frame.id, { shapeUserHeight: 160 })
  rescaleNodeTree(graph, frame.id, 2)
  expect(connector.connectorStart?.position).toEqual({ x: 20, y: 40 })
  expect(connector.connectorEnd?.position).toEqual({ x: 220, y: 440 })
  expect(connector.connectorControlPoints[0].position).toEqual({ x: 100, y: 0 })
  expect(connector.connectorCurveHandles).toEqual([
    { x: 2, y: 4 },
    { x: 6, y: 8 }
  ])
  expect(shape.shapeUserHeight).toBe(320)
})

test('an end pinned to a point scales with the layer it is on, and only then', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const outside = graph.createNode('RECTANGLE', page, { x: 900, width: 50, height: 50 })
  const component = graph.createNode('COMPONENT', page, { width: 500, height: 100 })
  const inside = graph.createNode('RECTANGLE', component.id, { width: 100, height: 100 })
  const at = { x: 10, y: 20 }
  const connector = createConnector(graph, component.id, {
    start: { nodeId: inside.id, magnet: 'NONE', position: at },
    end: { nodeId: outside.id, magnet: 'ABSOLUTE', position: at }
  })
  const shown = (node: SceneNode) =>
    [node.connectorStart, node.connectorEnd].map((end) => resolvedEnd(graph, node, end)?.position)
  const doubled = [{ x: 20, y: 40 }, at]

  const instance = expectDefined(graph.createInstance(component.id, page, { x: 1000 }))
  rescaleNodeTree(graph, instance.id, 2)
  expect(shown(childrenOf(graph, instance)[1])).toEqual(doubled)
  graph.syncInstances(component.id)
  expect(shown(childrenOf(graph, instance)[1])).toEqual(doubled)
  graph.detachInstance(instance.id)
  expect(shown(childrenOf(graph, instance)[1])).toEqual(doubled)

  rescaleNodeTree(graph, component.id, 2)
  expect(shown(connector)).toEqual(doubled)
})

test('a connector cloned out of an instance follows the layers cloned with it, or those it left', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const component = graph.createNode('COMPONENT', page, { width: 500, height: 100 })
  const row = graph.createNode('FRAME', component.id, { width: 500, height: 100 })
  const from = graph.createNode('RECTANGLE', row.id, { width: 100, height: 100 })
  const to = graph.createNode('RECTANGLE', row.id, { x: 400, width: 100, height: 100 })
  createConnector(graph, row.id, { start: boundEndpoint(from.id), end: boundEndpoint(to.id) })
  const instance = expectDefined(graph.createInstance(component.id, page, { x: 1000 }))
  const [rowCopy] = childrenOf(graph, instance)
  const [fromCopy, toCopy, connectorCopy] = childrenOf(graph, rowCopy)

  const clone = expectDefined(graph.cloneTree(rowCopy.id, page))
  const [clonedFrom, clonedTo, cloned] = childrenOf(graph, clone)
  expect(cloned.connectorStart?.nodeId).toBe(clonedFrom.id)
  expect(cloned.connectorEnd?.nodeId).toBe(clonedTo.id)

  const alone = expectDefined(graph.cloneTree(connectorCopy.id, page))
  expect(alone.connectorStart?.nodeId).toBe(fromCopy.id)
  expect(alone.connectorEnd?.nodeId).toBe(toCopy.id)
})
