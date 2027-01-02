import { beforeAll, expect, test } from 'bun:test'

import { idleRenderer } from '#core-tests/canvas/renderer/tiles/helpers'
import { surfacePixels } from '#core-tests/helpers/pixels'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { expectDefined } from '@open-pencil/test-support/assert'

import { TileImageCache, type RenderedTile } from '#core/canvas/renderer/tiles'
import { ChangePresentation } from '#core/canvas/renderer/tiles/changes'
import { drawPresentation, resolveVisible } from '#core/canvas/renderer/tiles/presentation'

let ck: Awaited<ReturnType<typeof getCanvasKit>>
beforeAll(async () => {
  ck = await getCanvasKit()
})

function tile(level: number, mark?: 'old' | 'removed' | 'crossing'): RenderedTile {
  const surface = expectDefined(ck.MakeSurface(512, 512), 'tile surface')
  const canvas = surface.getCanvas()
  canvas.clear(mark === 'removed' ? ck.WHITE : ck.Color4f(0, 0, 1, 1))
  if (mark) {
    const paint = new ck.Paint()
    paint.setColor(ck.RED)
    const marks = {
      removed: [100, 100, 200, 200] as const,
      crossing: [500, 5, 512, 20] as const,
      old: [5, 5, 20, 20] as const
    }
    const [left, top, right, bottom] = marks[mark]
    const rect = ck.LTRBRect(left, top, right, bottom)
    canvas.drawRect(rect, paint)
    paint.delete()
  }
  surface.flush()
  const image = surface.makeImageSnapshot()
  surface.dispose()
  return { ...tileMetadata(level), image }
}

test('a partly retired exact tile fills unaffected pixels while a fresh level covers the edit', () => {
  const cache = new TileImageCache()
  const coarse = tile(0.5, 'old')
  const fine = tile(1)
  const { renderer, surface } = idleRenderer(ck, 'page', { width: 512, height: 512 })
  const canvas = surface.getCanvas()
  try {
    cache.install(coarse, 1)
    cache.invalidateBounds('page', { minX: 10, minY: 10, maxX: 40, maxY: 40 }, 2)
    cache.install(fine, 2)
    cache.releaseHeld({ minX: 0, minY: 0, maxX: 512, maxY: 512 })
    const bounds = { minX: 0, minY: 0, maxX: 1024, maxY: 1024 }
    const presentation = resolveVisible(
      cache,
      [{ key: coarse.key, tile: cache.get(coarse.key) }],
      'page',
      0.5,
      bounds
    )
    canvas.clear(ck.WHITE)
    canvas.save()
    canvas.scale(0.5, 0.5)
    drawPresentation(renderer, canvas, presentation)
    canvas.restore()

    expect(presentation.incompleteContent).toBe(0)
    expect(surfacePixels(ck, surface).at(12, 12)).toEqual([0, 0, 255, 255])
    expect(surfacePixels(ck, surface).at(300, 300)).toEqual([0, 0, 255, 255])
  } finally {
    cache.clear()
    renderer.destroy()
  }
})

test.each([
  { minX: 0, minY: 0, maxX: 512, maxY: 512 },
  { minX: 100, minY: 100, maxX: 200, maxY: 200 }
])(
  'a removed old footprint outside the new content bounds is not presented before clearing ($maxX)',
  (viewport) => {
    const cache = new TileImageCache()
    const old = tile(1, 'removed')
    const content = { minX: 300, minY: 300, maxX: 400, maxY: 400 }
    const { renderer, surface } = idleRenderer(ck, 'page', { width: 512, height: 512 })
    const canvas = surface.getCanvas()
    try {
      cache.install(old, 1)
      cache.invalidateBounds('page', { minX: 100, minY: 100, maxX: 200, maxY: 200 }, 2)
      const { presentation, holding } = new ChangePresentation(cache, () => 0).present(
        (view) =>
          resolveVisible(
            cache,
            [{ key: old.key, tile: cache.get(old.key) }],
            'page',
            1,
            content,
            view,
            viewport
          ),
        viewport
      )
      canvas.clear(ck.WHITE)
      drawPresentation(renderer, canvas, presentation)
      expect(holding).toBe(false)
      expect(surfacePixels(ck, surface).at(150, 150)).toEqual([255, 255, 255, 255])
    } finally {
      cache.clear()
      renderer.destroy()
    }
  }
)

test('the held view combines revealed pixels with both sides of an unseen edit', () => {
  const cache = new TileImageCache()
  const oldLeft = tile(0.5, 'old')
  const oldRight = tile(0.5)
  const latestLeft = tile(0.5, 'crossing')
  oldRight.key.x = 1
  const bounds = { minX: 0, minY: 0, maxX: 2048, maxY: 1024 }
  const { renderer, surface } = idleRenderer(ck, 'page', { width: 1024, height: 512 })
  const canvas = surface.getCanvas()
  try {
    cache.install(oldLeft, 1)
    cache.install(oldRight, 1)
    cache.invalidateBounds('page', { minX: 10, minY: 10, maxX: 40, maxY: 40 }, 2)
    cache.invalidateBounds('page', { minX: 1000, minY: 10, maxX: 1100, maxY: 40 }, 2)
    cache.install(latestLeft, 2)
    cache.releaseHeld({ minX: 0, minY: 0, maxX: 512, maxY: 512 })
    const { presentation, holding } = new ChangePresentation(cache, () => 0).present(
      (view) =>
        resolveVisible(
          cache,
          [oldLeft.key, oldRight.key].map((key) => ({ key, tile: cache.get(key) })),
          'page',
          0.5,
          bounds,
          view
        ),
      bounds
    )
    canvas.clear(ck.WHITE)
    canvas.save()
    canvas.scale(0.5, 0.5)
    drawPresentation(renderer, canvas, presentation)
    canvas.restore()
    expect(holding).toBe(true)
    expect(surfacePixels(ck, surface).at(12, 12)).toEqual([0, 0, 255, 255])
    expect(surfacePixels(ck, surface).at(506, 12)).toEqual([0, 0, 255, 255])
    expect(surfacePixels(ck, surface).at(520, 12)).toEqual([0, 0, 255, 255])
  } finally {
    cache.clear()
    renderer.destroy()
  }
})

const UNALIGNED_MARK = { minX: 101, minY: 101, maxX: 201, maxY: 201 }

function unalignedTile(level: number, old: boolean, offset = 0): RenderedTile {
  const surface = expectDefined(ck.MakeSurface(512, 512), 'edge tile surface')
  const canvas = surface.getCanvas()
  canvas.clear(ck.WHITE)
  const paint = new ck.Paint()
  paint.setAntiAlias(true)
  canvas.scale(level, level)
  // A separate layer remains beside the edit, outside its sampling footprint.
  paint.setColor(ck.BLUE)
  canvas.drawRect(ck.LTRBRect(80, 101, 96, 201), paint)
  if (old) {
    paint.setColor(ck.RED)
    const { minX, minY, maxX, maxY } = UNALIGNED_MARK
    canvas.drawRect(ck.LTRBRect(minX + offset, minY + offset, maxX + offset, maxY + offset), paint)
  }
  paint.delete()
  surface.flush()
  const image = surface.makeImageSnapshot()
  surface.dispose()
  return { ...tileMetadata(level), image }
}

function tileMetadata(level: number): Omit<RenderedTile, 'image'> {
  return {
    key: { pageId: 'page', level, x: 0, y: 0 },
    chunkCount: 1,
    estimatedCost: 1,
    renderMs: 1,
    allocationMs: 0,
    drawMs: 1,
    flushMs: 0,
    snapshotMs: 0
  }
}

test('retired coarse texels cannot leave an outline outside an unaligned old edge', () => {
  const cache = new TileImageCache()
  const fresh = new TileImageCache()
  const { renderer, surface } = idleRenderer(ck, 'page', { width: 512, height: 512 })
  const canvas = surface.getCanvas()
  const key = { pageId: 'page', level: 0.7, x: 0, y: 0 }
  const viewport = { minX: 0, minY: 0, maxX: 512 / key.level, maxY: 512 / key.level }
  const draw = (source: TileImageCache) => {
    const presentation = resolveVisible(source, [{ key, tile: null }], 'page', key.level, viewport)
    canvas.clear(ck.WHITE)
    canvas.save()
    canvas.scale(key.level, key.level)
    drawPresentation(renderer, canvas, presentation)
    canvas.restore()
    return presentation
  }
  // The sampled destination columns lie just outside the old exact world bounds.
  const samples = [69, 70, 141, 142, 60]
  try {
    fresh.install(unalignedTile(0.25, false), 2)
    draw(fresh)
    const expected = samples.map((x) => surfacePixels(ck, surface).at(x, 100))
    expect(expected[0]).toEqual([255, 255, 255, 255])
    expect(expected[4]).toEqual([0, 0, 255, 255])

    cache.install(unalignedTile(0.25, true), 1)
    cache.invalidateBounds('page', UNALIGNED_MARK, 2)
    cache.releaseHeld(viewport)
    const partial = draw(cache)
    expect(partial.incompleteContent).toBe(1)
    expect(samples.map((x) => surfacePixels(ck, surface).at(x, 100))).toEqual(expected)

    // A newer, finer partial level covers the whole sampling footprint; the old coarse
    // tile still fills the rest of the viewport, including unaffected content.
    cache.install(unalignedTile(2, false), 2)
    const complete = draw(cache)
    expect(complete.incompleteContent).toBe(0)
    expect(samples.map((x) => surfacePixels(ck, surface).at(x, 100))).toEqual(expected)
  } finally {
    cache.clear()
    fresh.clear()
    renderer.destroy()
  }
})

test('coalesces many shown slivers without changing held old or unaffected pixels', () => {
  const cache = new TileImageCache()
  const { renderer, surface } = idleRenderer(ck, 'page', { width: 512, height: 512 })
  const canvas = surface.getCanvas()
  const bounds = { minX: 0, minY: 0, maxX: 512, maxY: 512 }
  const shown = { ...bounds, maxY: 256 }
  const rendered = (x: number): RenderedTile => {
    const tileSurface = expectDefined(ck.MakeSurface(512, 512), 'moving tile')
    const tileCanvas = tileSurface.getCanvas()
    const paint = new ck.Paint()
    tileCanvas.clear(ck.WHITE)
    paint.setColor(ck.BLUE)
    tileCanvas.drawRect(ck.LTRBRect(480, 10, 510, 30), paint)
    paint.setColor(ck.RED)
    tileCanvas.drawRect(ck.LTRBRect(x, 245, x + 12, 270), paint)
    paint.delete()
    tileSurface.flush()
    const image = tileSurface.makeImageSnapshot()
    tileSurface.dispose()
    return { ...tileMetadata(1), image }
  }
  const initial = rendered(10)
  cache.install(initial, 1)
  try {
    for (let step = 1; step <= 30; step++) {
      const x = 10 + step * 3
      cache.invalidateBounds('page', { minX: x - 3, minY: 245, maxX: x + 12, maxY: 270 }, step + 1)
      const next = rendered(x)
      expect(cache.install(next, step + 1)).not.toBeNull()
      const before = resolveVisible(
        cache,
        [{ key: next.key, tile: cache.get(next.key) }],
        'page',
        1,
        bounds,
        'previous',
        bounds
      )
      canvas.clear(ck.WHITE)
      drawPresentation(renderer, canvas, before)
      const beforePixels = surfacePixels(ck, surface)
      // The pending move must not replace previously revealed pixels prematurely.
      expect(beforePixels.at(x - 2, 250)).toEqual([255, 0, 0, 255])
      expect(beforePixels.at(x + 11, 250)).toEqual([255, 255, 255, 255])
      cache.releaseHeld(shown)
      const held = resolveVisible(
        cache,
        [{ key: next.key, tile: cache.get(next.key) }],
        'page',
        1,
        bounds,
        'previous',
        bounds
      )
      expect(held.incompleteContent).toBe(0)
      canvas.clear(ck.WHITE)
      drawPresentation(renderer, canvas, held)
      const pixels = surfacePixels(ck, surface)
      // The visible half shows the new edit; the unseen half still shows the original.
      expect(pixels.at(x + 5, 250)).toEqual([255, 0, 0, 255])
      expect(pixels.at(11, 250)).toEqual([255, 255, 255, 255])
      expect(pixels.at(15, 260)).toEqual([255, 0, 0, 255])
      expect(pixels.at(494, 20)).toEqual([0, 0, 255, 255])
      if (step > 4) expect(pixels.at(x + 5, 260)).toEqual([255, 255, 255, 255])
      expect(cache.byteSize()).toBeLessThanOrEqual(2 * 512 * 512 * 4)
    }
  } finally {
    cache.clear()
    renderer.destroy()
  }
})

test('fragmented fallback holes draw the changed layer and preserve unaffected content', () => {
  const cache = new TileImageCache()
  const { renderer, surface } = idleRenderer(ck, 'page', { width: 512, height: 512 })
  const canvas = surface.getCanvas()
  const key = { pageId: 'page', level: 0.25, x: 0, y: 0 }
  const viewport = { minX: 0, minY: 0, maxX: 2048, maxY: 2048 }
  const draw = () => {
    const visible = [{ key, tile: cache.get(key) }]
    const presentation = resolveVisible(cache, visible, 'page', key.level, viewport)
    canvas.clear(ck.WHITE)
    canvas.save()
    canvas.scale(key.level, key.level)
    drawPresentation(renderer, canvas, presentation)
    canvas.restore()
    return presentation
  }
  try {
    cache.install(unalignedTile(0.25, true), 1)
    cache.install(unalignedTile(0.5, true), 1)
    // 120 one-unit diagonal moves cross 30 coarse texel steps, leaving a staircase
    // of separate holes inside the finer tile and viewport.
    for (let i = 0; i < 120; i++) {
      for (const n of [i, i + 1]) {
        cache.invalidateBounds(
          'page',
          {
            minX: UNALIGNED_MARK.minX + n,
            minY: UNALIGNED_MARK.minY + n,
            maxX: UNALIGNED_MARK.maxX + n,
            maxY: UNALIGNED_MARK.maxY + n
          },
          i + 2
        )
      }
      cache.releaseHeld(viewport)
    }
    const partial = draw()
    expect(partial.incompleteContent).toBe(1)
    expect(surfacePixels(ck, surface).at(30, 30)).toEqual([255, 255, 255, 255])
    expect(surfacePixels(ck, surface).at(22, 30)).toEqual([0, 0, 255, 255])
    cache.install(unalignedTile(0.5, true, 120), 121)
    const complete = draw()
    expect(complete.fallback.length).toBeGreaterThan(1)
    expect(complete.incompleteContent).toBe(0)
    expect(surfacePixels(ck, surface).at(30, 30)).toEqual([255, 255, 255, 255])
    expect(surfacePixels(ck, surface).at(65, 65)).toEqual([255, 0, 0, 255])
    expect(surfacePixels(ck, surface).at(22, 30)).toEqual([0, 0, 255, 255])
  } finally {
    cache.clear()
    renderer.destroy()
  }
})
