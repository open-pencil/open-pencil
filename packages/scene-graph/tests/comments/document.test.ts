import { describe, expect, test } from 'bun:test'

import { SceneGraph, type CommentThread } from '@open-pencil/scene-graph'
import {
  commentAnchor,
  commentPosition,
  readComments,
  writeComments
} from '@open-pencil/scene-graph/comments'

function thread(id: string, patch: Partial<CommentThread> = {}): CommentThread {
  return {
    id,
    pageId: '0:1',
    x: 10,
    y: 20,
    author: 'Ada',
    text: id,
    createdAt: '2026-10-08T10:00:00.000Z',
    updatedAt: '2026-10-08T10:00:00.000Z',
    resolved: false,
    replies: [],
    ...patch
  }
}

describe('document comments', () => {
  test('skip malformed threads and read damaged data as no comments', () => {
    const graph = new SceneGraph()
    const root = graph.getNode(graph.rootId)
    if (!root) throw new Error('Root missing')
    const store = (value: string) =>
      graph.updateNode(root.id, {
        pluginData: [{ pluginId: 'open-pencil', key: 'comments', value }]
      })

    store('not json')
    expect(readComments(graph)).toEqual([])
    store(JSON.stringify([thread('a'), { id: 3 }, 'b']))
    expect(readComments(graph).map((entry) => entry.id)).toEqual(['a'])
  })

  test('removing every thread leaves no entry behind', () => {
    const graph = new SceneGraph()
    writeComments(graph, [thread('a')])
    writeComments(graph, [])
    expect(graph.getNode(graph.rootId)?.pluginData).toEqual([])
  })

  test('a pin follows the top-level layer under it and stays put without one', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    if (!page) throw new Error('Page missing')
    const frame = graph.createNode('FRAME', page.id, { x: 100, y: 50, width: 200, height: 100 })
    graph.createNode('RECTANGLE', frame.id, {
      x: 10,
      y: 10,
      width: 20,
      height: 20,
      fills: [{ type: 'SOLID', color: { r: 0.8, g: 0.8, b: 0.8, a: 1 }, opacity: 1, visible: true }]
    })

    const anchor = commentAnchor(graph, page.id, { x: 115, y: 65 })
    expect(anchor).toMatchObject({ nodeId: frame.id, offsetX: 15, offsetY: 15 })
    const pinned = { ...thread('a', { pageId: page.id }), ...anchor }
    graph.updateNode(frame.id, { x: 400 })
    expect(commentPosition(graph, pinned)).toEqual({ x: 415, y: 65 })

    expect(commentAnchor(graph, page.id, { x: 900, y: 900 }).nodeId).toBeNull()
  })

  test('inside a section a pin follows the frame it is on, not the whole section', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    if (!page) throw new Error('Page missing')
    const section = graph.createNode('SECTION', page.id, { x: 0, y: 0, width: 800, height: 600 })
    const frame = graph.createNode('FRAME', section.id, { x: 100, y: 100, width: 200, height: 100 })
    graph.createNode('RECTANGLE', frame.id, {
      x: 10,
      y: 10,
      width: 20,
      height: 20,
      fills: [{ type: 'SOLID', color: { r: 0.8, g: 0.8, b: 0.8, a: 1 }, opacity: 1, visible: true }]
    })

    expect(commentAnchor(graph, page.id, { x: 115, y: 115 }).nodeId).toBe(frame.id)
  })

  test('a pin on a spec is kept on the block under it, not the spec', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const spec = graph.createNode('SPEC', page.id, { x: 0, y: 0, width: 400, height: 300 })
    const block = graph.createNode('FRAME', spec.id, { x: 20, y: 100, width: 360, height: 60 })
    const text = graph.createNode('TEXT', block.id, { x: 10, y: 10, width: 200, height: 20 })
    const anchor = commentAnchor(graph, page.id, { x: 40, y: 115 }, text)
    expect(anchor).toMatchObject({ nodeId: block.id, offsetX: 20, offsetY: 15 })
    expect(commentAnchor(graph, page.id, { x: 5, y: 5 }, spec).nodeId).toBe(spec.id)
  })

  test('a pin in a spec nested in a frame is kept on its block too', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const frame = graph.createNode('FRAME', page.id, { x: 0, y: 0, width: 800, height: 600 })
    const spec = graph.createNode('SPEC', frame.id, { x: 10, y: 10, width: 400, height: 300 })
    const block = graph.createNode('FRAME', spec.id, { x: 20, y: 100, width: 360, height: 60 })
    expect(commentAnchor(graph, page.id, { x: 40, y: 120 }, block).nodeId).toBe(block.id)
    expect(commentAnchor(graph, page.id, { x: 40, y: 20 }, spec).nodeId).toBe(spec.id)
  })
})
