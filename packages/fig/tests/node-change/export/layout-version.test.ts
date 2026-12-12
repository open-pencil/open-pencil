import { expect, test } from 'bun:test'

import { FigBlobTable, nodeChangeToProps, sceneNodeToKiwi } from '#fig/node-change/index'

import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

const read = (fields: Partial<NodeChange>) =>
  nodeChangeToProps({ type: 'FRAME', ...fields } as NodeChange, []).shrinksPastPadding

function serialize(fields: Partial<SceneNode>) {
  const graph = new SceneGraph()
  const node = graph.createNode('FRAME', graph.getPages()[0].id, fields)
  return sceneNodeToKiwi(
    node,
    { sessionID: 1, localID: 1 },
    0,
    { value: 2 },
    graph,
    new FigBlobTable()
  )[0].stackLayoutVersion
}

test('an auto layout frame saved without a layout version can shrink past its padding', () => {
  expect(read({ stackMode: 'HORIZONTAL' })).toBe(true)
  expect(read({ stackMode: 'VERTICAL', stackLayoutVersion: 1 })).toBe(false)
  expect(read({})).toBe(false)
})

test('a frame saves the layout version it reads back with', () => {
  expect(serialize({ layoutMode: 'HORIZONTAL' })).toBe(1)
  expect(serialize({ layoutMode: 'VERTICAL', shrinksPastPadding: true })).toBeUndefined()
  expect(serialize({ layoutMode: 'NONE' })).toBeUndefined()
})

test('a legacy frame without auto layout reads back as it stays in the editor', () => {
  const graph = new SceneGraph()
  const node = graph.createNode('FRAME', graph.getPages()[0].id, {
    layoutMode: 'HORIZONTAL',
    shrinksPastPadding: true
  })
  graph.updateNode(node.id, { layoutMode: 'NONE' })
  const [saved] = sceneNodeToKiwi(
    node,
    { sessionID: 1, localID: 1 },
    0,
    { value: 2 },
    graph,
    new FigBlobTable()
  )
  expect(read(saved)).toBe(node.shrinksPastPadding)
})
