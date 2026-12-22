import { expect, test } from 'bun:test'

import { FigBlobTable, sceneNodeToKiwi } from '#fig/node-change/index'

import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

test('an outline moved out of a skewed frame is saved at its new size', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const frame = graph.createNode('FRAME', page, { width: 300, height: 300, skew: 30 })
  const { id } = graph.createNode('VECTOR', frame.id, { width: 100, height: 60, rotation: 30 })
  const node = expectDefined(graph.getNode(id), 'vector')
  node.fillGeometry = [
    { windingRule: 'NONZERO', commandsBlob: new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0, 0, 0]) }
  ]
  node.source.editedFields = []
  graph.reparentNode(id, page)
  expect(node.source.editedFields).toEqual(
    expect.arrayContaining(['width', 'height', 'fillGeometry'])
  )
  const [change] = sceneNodeToKiwi(
    node,
    { sessionID: 1, localID: 1 },
    0,
    { value: 2 },
    graph,
    new FigBlobTable()
  )
  expect(change.size?.x).toBeCloseTo(node.width, 3)
})
