import { describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import { SceneGraph, type CommentThread } from '@open-pencil/scene-graph'
import {
  commentPosition,
  commentRegion,
  commentThreadsSchema,
  createCommentThread,
  mergeCommentThreads,
  readComments,
  writeComments
} from '@open-pencil/scene-graph/comments'

const author = { name: 'Ada' }
const now = '2026-10-08T10:00:00.000Z'

function thread(id: string, patch: Partial<CommentThread> = {}): CommentThread {
  return {
    id,
    pageId: '0:1',
    x: 10,
    y: 20,
    author: 'Ada',
    text: id,
    createdAt: now,
    updatedAt: now,
    resolved: false,
    replies: [],
    ...patch
  }
}

describe('comment regions', () => {
  test('reads regions from document plugin data without dropping point comments or damaged entries', () => {
    const graph = new SceneGraph()
    const root = graph.getNode(graph.rootId)
    if (!root) throw new Error('Root missing')
    graph.updateNode(root.id, {
      pluginData: [
        {
          pluginId: 'open-pencil',
          key: 'comments',
          value: JSON.stringify([
            thread('point'),
            thread('region', { region: { x: 12, y: 34, width: 80, height: 40 } }),
            { ...thread('damaged'), region: 'not a rectangle' }
          ])
        }
      ]
    })

    const stored = readComments(graph)
    expect(stored.map((entry) => entry.id)).toEqual(['point', 'region', 'damaged'])
    expect(stored.find((entry) => entry.id === 'point')?.region).toBeUndefined()
    expect(stored.find((entry) => entry.id === 'region')?.region).toEqual({
      x: 12,
      y: 34,
      width: 80,
      height: 40
    })
    expect(stored.find((entry) => entry.id === 'damaged')?.region).toBeUndefined()
    expect(
      v.parse(commentThreadsSchema, [{ ...thread('partial'), region: { width: 50 } }])[0]?.region
    ).toEqual({
      x: 0,
      y: 0,
      width: 50,
      height: 0
    })
  })

  test('a region follows its anchor layer and writes back with it', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    if (!page) throw new Error('Page missing')
    const frame = graph.createNode('FRAME', page.id, { x: 100, y: 50, width: 200, height: 100 })
    graph.createNode('RECTANGLE', frame.id, {
      x: 10,
      y: 10,
      width: 180,
      height: 80,
      fills: [{ type: 'SOLID', color: { r: 0.8, g: 0.8, b: 0.8, a: 1 }, opacity: 1, visible: true }]
    })

    const created = createCommentThread(graph, {
      pageId: page.id,
      at: { x: 120, y: 70 },
      region: { x: 120, y: 70, width: 80, height: 40 },
      author,
      text: 'Keep this row',
      now
    })
    expect(created).toMatchObject({
      nodeId: frame.id,
      offsetX: 20,
      offsetY: 20,
      x: 120,
      y: 70,
      region: { x: 20, y: 20, width: 80, height: 40 }
    })
    expect(commentPosition(graph, created)).toEqual({ x: 120, y: 70 })
    expect(commentRegion(graph, created)).toEqual({ x: 120, y: 70, width: 80, height: 40 })

    graph.updateNode(frame.id, { x: 400, y: 150 })
    expect(commentPosition(graph, created)).toEqual({ x: 420, y: 170 })
    expect(commentRegion(graph, created)).toEqual({ x: 420, y: 170, width: 80, height: 40 })

    writeComments(graph, [created])
    expect(readComments(graph)).toEqual([created])
  })

  test('a region on empty canvas stays where it was drawn', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    if (!page) throw new Error('Page missing')
    const created = createCommentThread(graph, {
      pageId: page.id,
      at: { x: 900, y: 800 },
      region: { x: 900, y: 800, width: 60, height: 30 },
      author,
      text: 'Remove this',
      now
    })
    expect(created.nodeId).toBeNull()
    expect(commentRegion(graph, created)).toEqual({ x: 900, y: 800, width: 60, height: 30 })
  })

  test('merging keeps the region of the newer edit', () => {
    const base = thread('a', { region: { x: 1, y: 2, width: 30, height: 20 } })
    const resized = thread('a', {
      updatedAt: '2026-10-08T11:00:00.000Z',
      region: { x: 1, y: 2, width: 120, height: 80 }
    })
    const [merged] = mergeCommentThreads([resized], [base])
    expect(merged?.region).toEqual({ x: 1, y: 2, width: 120, height: 80 })
  })
})
