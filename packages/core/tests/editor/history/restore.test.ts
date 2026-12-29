import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'

import { keepOthersLayers } from '#core/editor/history/restore'
import { discardDuplicates } from '#core/editor/undo'

/** A frame in a frame that lists the outer one as its child, as damaged data can. */
function framesInCycle() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const outer = graph.createNode('FRAME', pageId)
  const inner = graph.createNode('FRAME', outer.id)
  const kept = graph.createNode('RECTANGLE', inner.id).id
  inner.childIds.push(outer.id)
  return { graph, pageId, outer: outer.id, inner: inner.id, kept }
}

test('a layer kept from frames in a parent cycle moves out once', () => {
  const { graph, pageId, outer, inner, kept } = framesInCycle()
  expect(keepOthersLayers(graph, new Set([outer, inner]))).toEqual(new Set([pageId]))
  expect(graph.getNode(pageId)?.childIds).toEqual([kept, outer])
})

test('copies in a parent cycle are discarded without the layer someone else put there', () => {
  const { graph, pageId, outer, inner, kept } = framesInCycle()
  discardDuplicates(graph, [outer], new Set([outer, inner]))
  expect(graph.getNode(pageId)?.childIds).toEqual([kept])
})
