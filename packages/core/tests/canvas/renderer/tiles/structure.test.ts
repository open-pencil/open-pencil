import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'

import { RenderChunkIndex, RenderChunkPictureCache } from '#core/canvas/renderer/chunks'
import { TileImageCache } from '#core/canvas/renderer/tiles'
import { AwaitingTiles } from '#core/canvas/renderer/tiles/awaiting'
import { applyStructureChanges } from '#core/canvas/renderer/tiles/structure'
import { TileSurfacePool } from '#core/canvas/renderer/tiles/surface-pool'

describe('structure changes', () => {
  test.each([{ into: 'the page' }, { into: 'a frame' }])(
    'a new frame of many new layers in $into rebuilds that frame, not the whole page',
    ({ into }) => {
      const graph = new SceneGraph()
      const pageId = graph.getPages()[0].id
      const screen = graph.createNode('FRAME', pageId, { width: 1000, height: 1000 })
      graph.createNode('RECTANGLE', screen.id, { width: 10, height: 10 })
      const { index } = RenderChunkIndex.build(graph, pageId)
      const parentId = into === 'a frame' ? screen.id : pageId
      const frame = graph.createNode('FRAME', parentId, { x: 100, width: 400, height: 400 })
      const children = Array.from({ length: 60 }, (_, i) =>
        graph.createNode('RECTANGLE', frame.id, { x: i * 5, width: 4, height: 4 })
      )
      const changes = [frame, ...children].map((node) => ({
        nodeId: node.id,
        parentId: node.parentId
      }))
      const page = {
        index,
        pageId,
        pictureCache: new RenderChunkPictureCache(),
        tileCache: new TileImageCache(),
        awaiting: new AwaitingTiles(new TileSurfacePool())
      }
      try {
        expect(applyStructureChanges(page, graph, changes, 1)).toBe(true)
        // The same chunks a page built from nothing has.
        const fresh = RenderChunkIndex.build(graph, pageId).index
        const chunksOf = (from: RenderChunkIndex) =>
          graph.getChildren(pageId).flatMap((top) =>
            [...graph.flattenTree(top.id)].map(({ node }) =>
              from
                .getChunksDependingOnNode(node.id)
                .map((chunk) => `${chunk.kind}:${chunk.nodeId}`)
                .sort()
            )
          )
        try {
          expect(chunksOf(index)).toEqual(chunksOf(fresh))
          expect(index.getChunksDependingOnNode(children[59].id).length).toBeGreaterThan(0)
        } finally {
          fresh.dispose()
        }
      } finally {
        index.dispose()
      }
    }
  )

  test('frames moved into a new group large enough to split all stay drawn, in order', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const frames = [0, 200, 400].map((x) => {
      const frame = graph.createNode('FRAME', pageId, { x, width: 150, height: 200 })
      for (let i = 0; i < 10; i++) {
        graph.createNode('RECTANGLE', frame.id, { x: i * 10, width: 8, height: 8 })
      }
      return frame
    })
    const { index } = RenderChunkIndex.build(graph, pageId)
    const group = graph.createNode('GROUP', pageId, { width: 550, height: 200 })
    for (const frame of frames) graph.reparentNode(frame.id, group.id)
    const changes = [group, ...frames].map(({ id }) => ({ nodeId: id, parentId: pageId }))
    const page = {
      index,
      pageId,
      pictureCache: new RenderChunkPictureCache(),
      tileCache: new TileImageCache(),
      awaiting: new AwaitingTiles(new TileSurfacePool())
    }
    const fresh = RenderChunkIndex.build(graph, pageId).index
    const everywhere = { minX: -1000, minY: -1000, maxX: 1000, maxY: 1000 }
    try {
      expect(applyStructureChanges(page, graph, changes, 1)).toBe(true)
      const drawn = (from: RenderChunkIndex) => from.search(everywhere).map((chunk) => chunk.id)
      expect(drawn(index)).toEqual(drawn(fresh))
    } finally {
      index.dispose()
      fresh.dispose()
    }
  })
})
