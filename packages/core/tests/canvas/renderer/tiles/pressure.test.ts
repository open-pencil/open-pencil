import { beforeAll, expect, test } from 'bun:test'

import { idleRenderer } from '#core-tests/canvas/renderer/tiles/helpers'
import { surfacePixels } from '#core-tests/helpers/pixels'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { solid } from '@open-pencil/test-support/paints'

import {
  TileImageCache,
  TiledSceneController,
  type RenderedTile
} from '#core/canvas/renderer/tiles'
import { viewportTileBytes } from '#core/canvas/renderer/tiles/cache'
import { ChangePresentation } from '#core/canvas/renderer/tiles/changes'
import type { TileKey, TileWorldBounds } from '#core/canvas/renderer/tiles/geometry'
import { drawPresentation, resolveVisible } from '#core/canvas/renderer/tiles/presentation'

let ck: Awaited<ReturnType<typeof getCanvasKit>>
beforeAll(async () => {
  ck = await getCanvasKit()
})

const TILE_BYTES = 512 * 512 * 4
type RGB = [number, number, number]

function tile(x: number, color: RGB, level = 1): RenderedTile {
  const surface = expectDefined(ck.MakeSurface(512, 512), 'pressure tile')
  surface.getCanvas().clear(ck.Color4f(...color, 1))
  surface.flush()
  const image = surface.makeImageSnapshot()
  surface.dispose()
  return {
    key: { pageId: 'page', x, y: 0, level },
    image,
    chunkCount: 1,
    estimatedCost: 1,
    renderMs: 1,
    allocationMs: 0,
    drawMs: 1,
    flushMs: 0,
    snapshotMs: 0
  }
}

function view(minX: number, maxX: number): TileWorldBounds {
  return { minX, minY: 0, maxX, maxY: 512 }
}

function present(
  cache: TileImageCache,
  changes: ChangePresentation,
  keys: TileKey[],
  shown: TileWorldBounds
) {
  return changes.present(
    (mode) =>
      resolveVisible(
        cache,
        keys.map((key) => ({ key, tile: cache.get(key) })),
        'page',
        1,
        shown,
        mode,
        shown
      ),
    shown
  )
}

test('a panned six-tile scene settles its edit at the minimum viewport budget', () => {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'page')
  const layer = graph.createNode('RECTANGLE', page.id, {
    x: 0,
    y: 0,
    width: 1600,
    height: 1200,
    fills: [solid(0, 0, 1)]
  })
  const { renderer, surface } = idleRenderer(ck, page.id, { width: 900, height: 500 })
  const canvas = surface.getCanvas()
  renderer.panX = -400
  renderer.panY = -400
  const controller = new TiledSceneController({ now: () => 0, tileCacheBudget: (bytes) => bytes })
  const points = [
    [50, 50],
    [200, 50],
    [850, 50],
    [50, 300],
    [200, 300],
    [850, 300]
  ] as const
  const frame = (generation: number) => {
    canvas.clear(ck.WHITE)
    const result = controller.renderFrame(renderer, canvas, graph, generation, 0)
    const pixels = surfacePixels(ck, surface)
    return { result, colors: points.map(([x, y]) => pixels.at(x, y)) }
  }
  try {
    let current = frame(1)
    for (let i = 0; i < 30 && current.result.pending; i++) current = frame(1)
    expect(current.result.pending).toBe(false)
    expect(controller.tileCacheBytes()).toBe(viewportTileBytes(900, 500))
    expect(controller.tileCacheBytes()).toBe(6 * TILE_BYTES)
    for (const color of current.colors) expect(color).toEqual([0, 0, 255, 255])
    graph.updateNode(layer.id, { fills: [solid(1, 0, 0)] })
    controller.invalidateNode(layer.id, graph)
    for (let i = 0; i < 12; i++) {
      current = frame(2)
      for (const color of current.colors) expect(color).not.toEqual([255, 255, 255, 255])
      if (!current.result.pending) break
    }
    expect(current.result.pending).toBe(false)
    expect(current.result.covered).toBe(true)
    for (const color of current.colors) expect(color).toEqual([255, 0, 0, 255])
  } finally {
    controller.destroy()
    renderer.destroy()
  }
})

test('preserves all current visible tiles when the budget fits their current textures alone', () => {
  const cache = new TileImageCache(2 * TILE_BYTES)
  const { renderer, surface } = idleRenderer(ck, 'page', { width: 1024, height: 512 })
  const canvas = surface.getCanvas()
  const bounds = view(0, 1024)
  const keys = [tile(0, [0, 0, 1]), tile(1, [1, 0, 0])].map((image) => {
    cache.install(image, 1)
    cache.markShown(image.key)
    return image.key
  })
  cache.watchLevels(new Set([1]))
  const changes = new ChangePresentation(cache, () => 0)
  try {
    for (let generation = 2; generation <= 5; generation++) {
      cache.beginFrame()
      for (const key of keys) cache.get(key)
      cache.invalidateBounds('page', bounds, generation)
      for (const next of [tile(0, [0, 1, 0]), tile(1, [0, 0, 0])]) {
        expect(cache.install(next, generation)).not.toBeNull()
      }
      const frame = present(cache, changes, keys, bounds)
      canvas.clear(ck.WHITE)
      drawPresentation(renderer, canvas, frame.presentation)
      const pixels = surfacePixels(ck, surface)
      expect(frame.presentation.exact).toHaveLength(2)
      expect(frame.holding).toBe(false)
      expect(pixels.at(10, 10)).toEqual([0, 255, 0, 255])
      expect(pixels.at(600, 10)).toEqual([0, 0, 0, 255])
      expect(cache.byteSize()).toBe(2 * TILE_BYTES)
    }
  } finally {
    cache.clear()
    renderer.destroy()
  }
})

// Disjoint strips from a change that covers the whole offscreen tile retain
// genuinely different earlier pixels, forcing the reviewed candidate's cap.
function exhaustOffscreenHistory(cache: TileImageCache, includeNeighbour = false) {
  const initial = tile(2, [0, 0, 1])
  cache.install(initial, 1)
  const bounds = view(1024, includeNeighbour ? 2048 : 1536)
  for (let step = 1; step <= 4; step++) {
    cache.invalidateBounds('page', bounds, step + 1)
    expect(cache.install(tile(2, [0, 1, 0]), step + 1)).not.toBeNull()
    if (step < 4) cache.releaseHeld(view(1024 + (step - 1) * 100, 1024 + step * 100))
  }
  return initial.key
}

test('an abandoned offscreen tile cannot prevent a complete visible historical view', () => {
  const cache = new TileImageCache()
  const { renderer, surface } = idleRenderer(ck, 'page', { width: 1024, height: 512 })
  const canvas = surface.getCanvas()
  const bounds = view(0, 1024)
  const first = tile(0, [0, 0, 1])
  const second = tile(1, [1, 0, 0])
  cache.install(first, 1)
  cache.install(second, 1)
  try {
    exhaustOffscreenHistory(cache)
    cache.invalidateBounds('page', bounds, 6)
    cache.install(tile(0, [0, 1, 0]), 6)
    const frame = present(
      cache,
      new ChangePresentation(cache, () => 0),
      [first.key, second.key],
      bounds
    )
    canvas.clear(ck.WHITE)
    drawPresentation(renderer, canvas, frame.presentation)
    const pixels = surfacePixels(ck, surface)
    expect(frame.holding).toBe(true)
    expect(pixels.at(10, 10)).toEqual([0, 0, 255, 255])
    expect(pixels.at(600, 10)).toEqual([255, 0, 0, 255])
  } finally {
    cache.clear()
    renderer.destroy()
  }
})

test('panning over clean content does not recreate abandoned history in a mixed previous view', () => {
  const cache = new TileImageCache()
  const { renderer, surface } = idleRenderer(ck, 'page', { width: 1024, height: 512 })
  const canvas = surface.getCanvas()
  const clean = tile(0, [0, 0, 0])
  const neighbour = tile(3, [1, 0, 0])
  cache.install(clean, 1)
  cache.install(neighbour, 1)
  try {
    const lost = exhaustOffscreenHistory(cache, true)
    const changes = new ChangePresentation(cache, () => 0)
    expect(present(cache, changes, [clean.key], view(0, 512)).holding).toBe(false)
    const frame = present(cache, changes, [lost, neighbour.key], view(1024, 2048))
    canvas.clear(ck.WHITE)
    canvas.save()
    canvas.translate(-1024, 0)
    drawPresentation(renderer, canvas, frame.presentation)
    canvas.restore()
    const pixels = surfacePixels(ck, surface)
    expect(frame.holding).toBe(false)
    expect(pixels.at(10, 10)).toEqual([0, 255, 0, 255])
    expect(pixels.at(600, 10)).toEqual([255, 0, 0, 255])
    cache.install(tile(3, [0, 0, 0]), 5)
    const completed = present(cache, changes, [lost, neighbour.key], view(1024, 2048))
    expect(completed.holding).toBe(false)
    expect(completed.presentation.incompleteContent).toBe(0)
  } finally {
    cache.clear()
    renderer.destroy()
  }
})

test('retired coarse content stays excluded after the finer current tile is evicted', () => {
  const cache = new TileImageCache(2 * TILE_BYTES)
  const { renderer, surface } = idleRenderer(ck, 'page', { width: 512, height: 512 })
  const canvas = surface.getCanvas()
  const bounds = view(0, 512)
  const edit = { minX: 100, minY: 100, maxX: 200, maxY: 200 }
  const coarse = tile(0, [0, 0, 1], 0.5)
  const fine = tile(0, [0, 1, 0])
  cache.install(coarse, 1)
  cache.markShown(coarse.key)
  cache.invalidateBounds('page', edit, 2)
  cache.install(fine, 2)
  cache.markShown(fine.key)
  cache.releaseHeld(bounds)
  try {
    cache.get(coarse.key)
    cache.watchLevels(new Set([0.5, 1]))
    cache.install(tile(3, [0, 0, 0]), 2)
    expect(cache.get(fine.key)).toBeNull()
    const changes = new ChangePresentation(cache, () => 0)
    const uncovered = present(cache, changes, [fine.key], bounds)
    expect(uncovered.presentation.incompleteContent).toBeGreaterThan(0)
    canvas.clear(ck.WHITE)
    drawPresentation(renderer, canvas, uncovered.presentation)
    const fallbackPixels = surfacePixels(ck, surface)
    expect(fallbackPixels.at(150, 150)).toEqual([255, 255, 255, 255])
    expect(fallbackPixels.at(50, 50)).toEqual([0, 0, 255, 255])
    cache.install(tile(0, [0, 1, 0]), 2)
    const recovered = present(cache, changes, [fine.key], bounds)
    expect(recovered.presentation.incompleteContent).toBe(0)
    canvas.clear(ck.WHITE)
    drawPresentation(renderer, canvas, recovered.presentation)
    expect(surfacePixels(ck, surface).at(150, 150)).toEqual([0, 255, 0, 255])
  } finally {
    cache.clear()
    renderer.destroy()
  }
})

test('preserves unsampled diagonal edits and disjoint refinement during partial presentations', () => {
  const cache = new TileImageCache()
  const { renderer, surface } = idleRenderer(ck, 'page', { width: 512, height: 512 })
  const canvas = surface.getCanvas()
  const bounds = view(0, 512)
  const shown = { ...bounds, maxY: 256 }
  const rendered = (x: number, y: number): RenderedTile => {
    const image = expectDefined(ck.MakeSurface(512, 512), 'diagonal tile')
    const tileCanvas = image.getCanvas()
    const paint = new ck.Paint()
    tileCanvas.clear(ck.WHITE)
    paint.setColor(ck.BLUE)
    tileCanvas.drawRect(ck.LTRBRect(480, 10, 510, 30), paint)
    paint.setColor(ck.RED)
    tileCanvas.drawRect(ck.LTRBRect(x, y, x + 12, y + 30), paint)
    paint.delete()
    image.flush()
    const snapshot = image.makeImageSnapshot()
    image.dispose()
    return {
      key: { pageId: 'page', level: 1, x: 0, y: 0 },
      image: snapshot,
      chunkCount: 1,
      estimatedCost: 1,
      renderMs: 1,
      allocationMs: 0,
      drawMs: 0,
      flushMs: 0,
      snapshotMs: 0
    }
  }
  const first = rendered(10, 240)
  cache.install(first, 1)
  const drawPrevious = () => {
    const previous = resolveVisible(
      cache,
      [{ key: first.key, tile: cache.get(first.key) }],
      'page',
      1,
      bounds,
      'previous',
      bounds
    )
    expect(previous.incompleteContent).toBe(0)
    canvas.clear(ck.WHITE)
    drawPresentation(renderer, canvas, previous)
    return surfacePixels(ck, surface)
  }
  try {
    for (let step = 1; step <= 30; step++) {
      const x = 10 + step * 3
      const y = 240 + step / 4
      const generation = step + 1
      cache.invalidateBounds(
        'page',
        { minX: x - 3, minY: y - 0.25, maxX: x + 12, maxY: y + 30 },
        generation
      )
      if (step % 5 === 0) {
        cache.invalidateBounds(
          'page',
          { minX: 480, minY: 10, maxX: 510, maxY: 30 },
          generation,
          'refinement'
        )
      }
      expect(cache.install(rendered(x, y), generation)).not.toBeNull()
      const before = drawPrevious()
      expect(before.at(x - 2, 253)).toEqual([255, 0, 0, 255])
      expect(before.at(x + 11, 253)).toEqual([255, 255, 255, 255])
      cache.releaseHeld(shown)
      const after = drawPrevious()
      expect(after.at(x + 5, 253)).toEqual([255, 0, 0, 255])
      expect(after.at(11, 253)).toEqual([255, 255, 255, 255])
      expect(after.at(15, 260)).toEqual([255, 0, 0, 255])
      expect(after.at(494, 20)).toEqual([0, 0, 255, 255])
      expect(cache.byteSize()).toBeLessThanOrEqual(2 * TILE_BYTES)
    }
  } finally {
    cache.clear()
    renderer.destroy()
  }
})
