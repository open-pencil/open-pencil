import { afterEach, beforeAll, describe, expect, test } from 'bun:test'

import { uniq } from 'es-toolkit'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { SkiaRenderer } from '#core/canvas'
import {
  type RenderChunk,
  RenderChunkIndex,
  RenderChunkPictureCache
} from '#core/canvas/renderer/chunks'
import { type TileKey, tileWorldBounds } from '#core/canvas/renderer/tiles'
import {
  recordTilePictures,
  tileChunks,
  type TileRecordingProgress
} from '#core/canvas/renderer/tiles/render'

const LAYERS_PER_ROW = 20
const ROWS = 10
const LAYER_COUNT = LAYERS_PER_ROW * ROWS
const RECORDINGS_PER_FRAME = 3

let ck: Awaited<ReturnType<typeof getCanvasKit>>
const disposables: { delete: () => void }[] = []

beforeAll(async () => {
  ck = await getCanvasKit()
})

afterEach(() => {
  for (const disposable of disposables.splice(0)) {
    disposable.delete()
  }
})

function crowdedTile() {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'default page')
  const key: TileKey = { pageId: page.id, level: 1, x: 0, y: 0 }
  const bounds = tileWorldBounds(key)
  const cell = (bounds.maxX - bounds.minX) / LAYERS_PER_ROW
  for (let at = 0; at < LAYER_COUNT; at++) {
    graph.createNode('RECTANGLE', page.id, {
      x: bounds.minX + (at % LAYERS_PER_ROW) * cell,
      y: bounds.minY + Math.floor(at / LAYERS_PER_ROW) * cell,
      width: cell / 2,
      height: cell / 2
    })
  }
  const { index } = RenderChunkIndex.build(graph, page.id)
  disposables.push({ delete: () => index.dispose() })
  const surface = expectDefined(ck.MakeSurface(64, 64), 'record surface')
  const renderer = new SkiaRenderer(ck, surface)
  disposables.push({ delete: () => renderer.destroy() })
  return { graph, pageId: page.id, key, index, renderer }
}

function countingPictureCache() {
  const cache = new RenderChunkPictureCache()
  disposables.push({ delete: () => cache.clear() })
  const counts = { checks: 0, ticks: 0 }
  const has = cache.has.bind(cache)
  const get = cache.get.bind(cache)
  cache.has = (renderer, chunk) => {
    counts.checks++
    return has(renderer, chunk)
  }
  cache.get = (renderer, graph, chunk) => {
    counts.ticks++
    return get(renderer, graph, chunk)
  }
  return { cache, counts }
}

function recordUntilComplete(
  scene: ReturnType<typeof crowdedTile>,
  pictures: ReturnType<typeof countingPictureCache>,
  progress: TileRecordingProgress,
  betweenFrames: (frame: number) => void = () => undefined
) {
  const recorded: RenderChunk[] = []
  let frames = 0
  for (;;) {
    frames++
    const complete = recordTilePictures(
      scene.renderer,
      scene.graph,
      scene.index,
      pictures.cache,
      progress,
      scene.key,
      { now: () => pictures.counts.ticks, remainingMs: RECORDINGS_PER_FRAME },
      (chunk) => recorded.push(chunk)
    )
    if (complete) {
      return { recorded, frames }
    }
    betweenFrames(frames)
  }
}

function allRecorded(
  scene: ReturnType<typeof crowdedTile>,
  pictures: ReturnType<typeof countingPictureCache>
): boolean {
  return tileChunks(scene.index, scene.key).every((chunk) =>
    pictures.cache.has(scene.renderer, chunk)
  )
}

describe('recording a tile over several frames', () => {
  test('records every chunk once and checks each about twice however many frames it takes', () => {
    const scene = crowdedTile()
    const pictures = countingPictureCache()
    const chunkCount = tileChunks(scene.index, scene.key).length
    expect(chunkCount).toBe(LAYER_COUNT)

    const { recorded, frames } = recordUntilComplete(scene, pictures, new WeakMap())

    expect(frames).toBeGreaterThan(LAYER_COUNT / (RECORDINGS_PER_FRAME + 1))
    expect(uniq(recorded.map((chunk) => chunk.id))).toHaveLength(chunkCount)
    expect(recorded).toHaveLength(chunkCount)
    expect(pictures.counts.checks).toBeLessThanOrEqual(2 * chunkCount + frames)
  })

  test('records again a picture dropped while the tile waited for the next frame', () => {
    const scene = crowdedTile()
    const pictures = countingPictureCache()
    const [first] = tileChunks(scene.index, scene.key)

    const { recorded } = recordUntilComplete(scene, pictures, new WeakMap(), (frame) => {
      if (frame === 2) {
        pictures.cache.invalidate(first.id)
      }
    })

    expect(recorded.filter((chunk) => chunk.id === first.id)).toHaveLength(2)
    expect(allRecorded(scene, pictures)).toBe(true)
  })

  test('records a chunk added between frames, and every other chunk only once', () => {
    const scene = crowdedTile()
    const pictures = countingPictureCache()
    const bounds = tileWorldBounds(scene.key)
    let addedId = ''

    const { recorded, frames } = recordUntilComplete(scene, pictures, new WeakMap(), (frame) => {
      if (frame !== 2) {
        return
      }
      const added = scene.graph.createNode('RECTANGLE', scene.pageId, {
        x: bounds.minX + 1,
        y: bounds.maxY - 2,
        width: 1,
        height: 1
      })
      addedId = added.id
      scene.index.rebuildTop(scene.graph, scene.pageId, added.id)
    })

    const chunkCount = tileChunks(scene.index, scene.key).length
    expect(chunkCount).toBe(LAYER_COUNT + 1)
    expect(recorded.filter((chunk) => chunk.nodeId === addedId)).toHaveLength(1)
    expect(uniq(recorded.map((chunk) => chunk.id))).toHaveLength(chunkCount)
    expect(recorded).toHaveLength(chunkCount)
    // Starting over costs one more pass over the tile, not one per frame.
    expect(pictures.counts.checks).toBeLessThanOrEqual(3 * chunkCount + frames)
  })
})
