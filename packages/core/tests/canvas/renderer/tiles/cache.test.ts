import { describe, expect, mock, test } from 'bun:test'

import { asDouble } from '#core-tests/canvas/helpers'

import type { Image as CKImage } from '@open-pencil/canvaskit'

import { TileImageCache, type RenderedTile } from '#core/canvas/renderer/tiles'
import type { TileView } from '#core/canvas/renderer/tiles/cache'
import { ChangePresentation } from '#core/canvas/renderer/tiles/changes'
import type { TileKey } from '#core/canvas/renderer/tiles/geometry'
import { resolveVisible } from '#core/canvas/renderer/tiles/presentation'

function tile(x: number): RenderedTile {
  const image = asDouble<CKImage>({
    width: () => 256,
    height: () => 256,
    delete: mock()
  })
  return {
    key: { pageId: 'page', level: 1, x, y: 0 },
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

describe('tile image cache', () => {
  test('disposes rejected tiles without returning a deleted image', () => {
    const cache = new TileImageCache(1)
    const oversized = tile(0)
    expect(cache.install(oversized, 1)).toBeNull()
    expect(oversized.image?.delete).toHaveBeenCalledTimes(1)
    expect(cache.size()).toBe(0)
    expect(cache.byteSize()).toBe(0)
    cache.clear()
    expect(oversized.image?.delete).toHaveBeenCalledTimes(1)
  })

  test('replaces native images and reports memory', () => {
    const cache = new TileImageCache()
    const first = tile(0)
    const second = tile(0)
    cache.install(first, 1)
    cache.install(second, 2)

    expect(first.image?.delete).toHaveBeenCalledTimes(1)
    expect(cache.size()).toBe(1)
    expect(cache.byteSize()).toBe(256 * 256 * 4)
    cache.clear()
    expect(second.image?.delete).toHaveBeenCalledTimes(1)
  })

  test('marks intersecting tiles outdated and advances unaffected generations', () => {
    const cache = new TileImageCache()
    const first = tile(0)
    const second = tile(1)
    cache.install(first, 1)
    cache.install(second, 1)

    expect(cache.invalidateBounds('page', { minX: 600, minY: 10, maxX: 640, maxY: 40 }, 2)).toBe(1)
    expect(cache.get(first.key)?.contentGeneration).toBe(2)
    // The changed tile stays to draw until replaced, due for rendering through later generations.
    expect(cache.get(second.key)).toMatchObject({ outdated: true, contentGeneration: 1 })
    cache.advanceGeneration(3)
    expect(cache.get(second.key)).toMatchObject({ outdated: true, contentGeneration: 2 })
    expect(second.image?.delete).not.toHaveBeenCalled()

    // Its replacement takes its place and holds its image, which goes once the change is drawn.
    cache.install(tile(1), 3)
    expect(cache.get(second.key)?.outdated).toBeUndefined()
    expect(cache.get(second.key)?.previous?.image).toBe(second.image)
    expect(second.image?.delete).not.toHaveBeenCalled()
    expect(cache.byteSize()).toBe(3 * 256 * 256 * 4)
    cache.releaseHeld()
    expect(second.image?.delete).toHaveBeenCalledTimes(1)
    expect(cache.get(second.key)?.previous).toBeUndefined()
    expect(cache.byteSize()).toBe(2 * 256 * 256 * 4)
    cache.clear()
  })

  test('retires a stale level only when its edit has actually been shown', () => {
    const cache = new TileImageCache()
    const fine = tile(2)
    const coarse = tile(1)
    coarse.key.level = 0.5
    const unrelated = tile(5)
    cache.install(fine, 1)
    cache.install(coarse, 1)
    cache.install(unrelated, 1)
    const changed = { minX: 1100, minY: 100, maxX: 1200, maxY: 200 }
    cache.invalidateBounds('page', changed, 2)
    const elsewhere = { minX: 0, minY: 0, maxX: 512, maxY: 512 }
    cache.releaseHeld(elsewhere)
    expect(cache.get(coarse.key)).toMatchObject({ outdated: true })
    expect(coarse.image?.delete).not.toHaveBeenCalled()

    const replacement = tile(2)
    cache.install(replacement, 2)
    cache.releaseHeld({ minX: 1024, minY: 0, maxX: 1536, maxY: 512 })
    expect(cache.get(fine.key)?.image).toBe(replacement.image)
    expect(cache.get(fine.key)?.previous).toBeUndefined()
    expect(cache.get(coarse.key)?.image).toBe(coarse.image)
    expect(cache.fallbackCoverage(fine.key, [0.5], changed)).toBeNull()
    expect(coarse.image?.delete).not.toHaveBeenCalled()
    expect(fine.image?.delete).toHaveBeenCalledTimes(1)
    expect(cache.get(unrelated.key)?.image).toBe(unrelated.image)
    cache.clear()
    expect(coarse.image?.delete).toHaveBeenCalledTimes(1)
  })

  test('keeps coverage in an unedited gap, in an incomplete view, and during refinement', () => {
    const cache = new TileImageCache()
    const coarse = tile(0)
    coarse.key.level = 0.5
    const refining = tile(2)
    cache.install(coarse, 1)
    cache.install(refining, 1)
    const left = { minX: 10, minY: 10, maxX: 40, maxY: 40 }
    const right = { minX: 800, minY: 10, maxX: 830, maxY: 40 }
    cache.invalidateBounds('page', left, 2)
    cache.invalidateBounds('page', right, 2)
    cache.invalidateBounds('page', { minX: 1100, minY: 10, maxX: 1130, maxY: 40 }, 2, 'refinement')
    cache.releaseHeld({ minX: 400, minY: 0, maxX: 600, maxY: 100 })
    expect(cache.get(coarse.key)).toMatchObject({ outdated: true })
    cache.releaseHeld(left, false)
    expect(cache.get(coarse.key)).toMatchObject({ outdated: true })
    cache.releaseHeld({ minX: 1024, minY: 0, maxX: 1536, maxY: 512 })
    expect(cache.get(refining.key)).toMatchObject({ outdated: true, refining: true })
    cache.releaseHeld(left)
    const leftKey = { pageId: 'page', level: 1, x: 0, y: 0 }
    const rightKey = { pageId: 'page', level: 1, x: 1, y: 0 }
    expect(cache.fallbackCoverage(leftKey, [0.5], left)).toBeNull()
    expect(cache.fallbackCoverage(rightKey, [0.5], right)?.tiles[0]?.image).toBe(coarse.image)
    expect(coarse.image?.delete).not.toHaveBeenCalled()
    expect(refining.image?.delete).not.toHaveBeenCalled()
    cache.clear()
  })

  test('holds what a tile showed before the first of the changes drawn since', () => {
    const cache = new TileImageCache()
    const before = tile(0)
    const middle = tile(0)
    const after = tile(0)
    cache.install(before, 1)
    const bounds = { minX: 0, minY: 0, maxX: 10, maxY: 10 }
    cache.invalidateBounds('page', bounds, 2)
    cache.install(middle, 2)
    cache.invalidateBounds('page', bounds, 3)
    cache.install(after, 3)
    // The tile in between was never the whole view: it goes, and the first one stays held.
    expect(middle.image?.delete).toHaveBeenCalledTimes(1)
    expect(before.image?.delete).not.toHaveBeenCalled()
    expect(cache.holdsPrevious()).toBe(true)
    cache.clear()
    expect(before.image?.delete).toHaveBeenCalledTimes(1)
    expect(after.image?.delete).toHaveBeenCalledTimes(1)
    expect(cache.holdsPrevious()).toBe(false)
  })

  test('evicts least recently used tiles within its byte budget', () => {
    const bytes = 256 * 256 * 4
    const cache = new TileImageCache(bytes * 2)
    const first = tile(0)
    const second = tile(1)
    const third = tile(2)
    cache.install(first, 1)
    cache.install(second, 1)
    cache.get(first.key)
    cache.install(third, 1)

    expect(second.image?.delete).toHaveBeenCalledTimes(1)
    expect(cache.get(first.key)).not.toBeNull()
    expect(cache.get(third.key)).not.toBeNull()
    cache.clear()
  })

  test('gives up tiles no frame showed before older ones a frame did', () => {
    const bytes = 256 * 256 * 4
    const cache = new TileImageCache(bytes * 3)
    const [shown, unshown, current, next, last] = [0, 1, 2, 3, 4].map(tile)
    cache.install(shown, 1)
    cache.markShown(shown.key)
    cache.install(unshown, 1)
    cache.install(current, 1)

    // The shown tile is the least recently used, but a tile never shown goes first.
    cache.beginFrame()
    cache.install(next, 1)
    expect(unshown.image?.delete).toHaveBeenCalledTimes(1)
    expect(shown.image?.delete).not.toHaveBeenCalled()

    // A tile the frame uses stays, so the next unshown one from an earlier frame goes.
    cache.beginFrame()
    cache.get(current.key)
    cache.install(last, 1)
    expect(next.image?.delete).toHaveBeenCalledTimes(1)
    expect(current.image?.delete).not.toHaveBeenCalled()

    // With nothing else to give up, the least recently used tile goes, shown or not.
    cache.beginFrame()
    cache.get(current.key)
    cache.get(last.key)
    cache.install(tile(5), 1)
    expect(shown.image?.delete).toHaveBeenCalledTimes(1)
    cache.clear()
  })
})

describe('tile fallback lookup', () => {
  function tileAt(level: number, x: number, y: number): RenderedTile {
    const rendered = tile(x)
    return { ...rendered, key: { pageId: 'page', level, x, y } }
  }

  test('covers a missing tile with the nearest level that spans its area', () => {
    const cache = new TileImageCache()
    // Level 1 tiles span 256 world units; level 2 tiles span 128.
    cache.install(tileAt(1, 0, 0), 1)
    cache.install(tileAt(0.5, 0, 0), 1)
    const fallback = cache.findFallback(
      { pageId: 'page', level: 2, x: 1, y: 1 },
      cache.fallbackLevels('page', 2)
    )
    expect(fallback?.map((entry) => entry.key.level)).toEqual([1])

    // An outdated tile still stands in until it is drawn again.
    cache.invalidateBounds('page', { minX: 0, minY: 0, maxX: 256, maxY: 256 }, 2)
    expect(
      cache
        .findFallback({ pageId: 'page', level: 2, x: 1, y: 1 }, cache.fallbackLevels('page', 2))
        ?.map((entry) => entry.key.level)
    ).toEqual([1])
    cache.clear()

    // Without a level-1 tile, the coarser level-0.5 tile spans the area.
    const coarser = new TileImageCache()
    coarser.install(tileAt(0.5, 0, 0), 1)
    expect(
      coarser
        .findFallback({ pageId: 'page', level: 2, x: 1, y: 1 }, coarser.fallbackLevels('page', 2))
        ?.map((entry) => entry.key.level)
    ).toEqual([0.5])
    coarser.clear()
  })

  test('holds both sides of an unshown edit after another region was presented', () => {
    const cache = new TileImageCache()
    const left = tileAt(0.5, 0, 0)
    const right = tileAt(0.5, 1, 0)
    const fine = tileAt(1, 0, 0)
    for (const rendered of [left, right, fine]) cache.install(rendered, 1)
    cache.invalidateBounds('page', { minX: 10, minY: 10, maxX: 40, maxY: 40 }, 2)
    cache.invalidateBounds('page', { minX: 1000, minY: 10, maxX: 1100, maxY: 40 }, 2)
    const newLeft = tileAt(0.5, 0, 0)
    cache.install(newLeft, 2)
    cache.install(tileAt(1, 0, 0), 2)
    cache.releaseHeld({ minX: 0, minY: 0, maxX: 512, maxY: 512 })
    cache.invalidateBounds('page', { minX: 1800, minY: 10, maxX: 1840, maxY: 40 }, 3)
    const crossing = { minX: 900, minY: 0, maxX: 1200, maxY: 100 }
    const visible = [left.key, right.key].map((key) => ({ key, tile: cache.get(key) }))
    const content = { minX: 0, minY: 0, maxX: 2048, maxY: 1024 }
    const { presentation, holding } = new ChangePresentation(cache, () => 0).present(
      (view) => resolveVisible(cache, visible, 'page', 0.5, content, view, crossing),
      crossing
    )
    expect(holding).toBe(true)
    expect(presentation.exact.map(({ tile }) => tile.image)).toEqual([left.image, right.image])
    expect(left.image?.delete).not.toHaveBeenCalled()
    cache.clear()
    expect(left.image?.delete).toHaveBeenCalledTimes(1)
  })

  test('holds an unseen edit even when the revealed region has no other cached level', () => {
    const cache = new TileImageCache()
    const left = tileAt(0.5, 0, 0)
    const right = tileAt(0.5, 1, 0)
    cache.install(left, 1)
    cache.install(right, 1)
    const first = { minX: 10, minY: 10, maxX: 40, maxY: 40 }
    const crossing = { minX: 1000, minY: 10, maxX: 1100, maxY: 40 }
    cache.invalidateBounds('page', first, 2)
    cache.invalidateBounds('page', crossing, 2)
    const after = tileAt(0.5, 0, 0)
    cache.install(after, 2)
    cache.releaseHeld({ minX: 0, minY: 0, maxX: 512, maxY: 512 })
    const content = { minX: 0, minY: 0, maxX: 2048, maxY: 1024 }
    const changes = new ChangePresentation(cache, () => 0)
    const present = () =>
      changes.present(
        (view) =>
          resolveVisible(
            cache,
            [left.key, right.key].map((key) => ({ key, tile: cache.get(key) })),
            'page',
            0.5,
            content,
            view
          ),
        content
      )
    expect(present().holding).toBe(true)
    const third = tileAt(0.5, 0, 0)
    cache.invalidateBounds('page', first, 3)
    cache.install(third, 3)
    // The pixels revealed by the first edit must still be available to hold the next edit.
    expect(present().holding).toBe(true)
    expect(after.image?.delete).not.toHaveBeenCalled()
    expect(cache.byteSize()).toBe(4 * 256 * 256 * 4)
    cache.clear()
    for (const rendered of [left, right, after, third]) {
      expect(rendered.image?.delete).toHaveBeenCalledTimes(1)
    }
  })

  test('keeps an unedited half available as a fallback after the other half is shown', () => {
    const cache = new TileImageCache()
    const coarse = tileAt(0.5, 0, 0)
    cache.install(coarse, 1)
    cache.invalidateBounds('page', { minX: 10, minY: 10, maxX: 40, maxY: 40 }, 2)
    cache.install(tileAt(1, 0, 0), 2)
    cache.releaseHeld({ minX: 0, minY: 0, maxX: 512, maxY: 512 })
    const key = { pageId: 'page', level: 1, x: 1, y: 0 }
    const coverage = cache.fallbackCoverage(key, cache.fallbackLevels('page', 1))
    expect(coverage?.complete).toBe(true)
    expect(coverage?.tiles[0]?.image).toBe(coarse.image)
    expect(coarse.image?.delete).not.toHaveBeenCalled()
    cache.clear()
    expect(coarse.image?.delete).toHaveBeenCalledTimes(1)
  })

  test('a partially shown edit retains its unseen portion across a subsequent edit', () => {
    const cache = new TileImageCache()
    const coarse = tileAt(0.5, 0, 0)
    cache.install(coarse, 1)
    const crossing = { minX: 500, minY: 10, maxX: 550, maxY: 40 }
    cache.invalidateBounds('page', crossing, 2)
    cache.install(tileAt(1, 0, 0), 2)
    cache.releaseHeld({ minX: 0, minY: 0, maxX: 512, maxY: 512 })
    cache.invalidateBounds('page', { minX: 505, minY: 10, maxX: 535, maxY: 40 }, 3)
    const left = { pageId: 'page', level: 1, x: 0, y: 0 }
    const right = { ...left, x: 1 }
    expect(cache.fallbackCoverage(left, [0.5], { ...crossing, maxX: 512 })).toBeNull()
    expect(cache.fallbackCoverage(right, [0.5], { ...crossing, minX: 512 })?.tiles[0]?.image).toBe(
      coarse.image
    )
    cache.clear()
  })

  test('disposes an image only once its whole coverage is retired', () => {
    const cache = new TileImageCache()
    const coarse = tileAt(0.5, 0, 0)
    cache.install(coarse, 1)
    cache.invalidateBounds('page', { minX: 0, minY: 0, maxX: 1024, maxY: 1024 }, 2)
    cache.releaseHeld({ minX: 0, minY: 0, maxX: 512, maxY: 1024 })
    expect(coarse.image?.delete).not.toHaveBeenCalled()
    cache.releaseHeld({ minX: 512, minY: 0, maxX: 1024, maxY: 1024 })
    expect(cache.get(coarse.key)).toBeNull()
    expect(coarse.image?.delete).toHaveBeenCalledTimes(1)
    expect(cache.byteSize()).toBe(0)
    cache.clear()
    expect(coarse.image?.delete).toHaveBeenCalledTimes(1)
  })

  test('disposes a fully retired tile when the complete fallback frame releases its hold', () => {
    const cache = new TileImageCache()
    const first = tileAt(1, 0, 0)
    const current = tileAt(1, 0, 0)
    const fallback = tileAt(0.5, 0, 0)
    const viewport = { minX: 0, minY: 0, maxX: 512, maxY: 512 }
    cache.install(first, 1)
    cache.invalidateBounds('page', { minX: 100, minY: 100, maxX: 200, maxY: 200 }, 2)
    cache.install(current, 2)
    cache.invalidateBounds('page', viewport, 3)
    cache.install(fallback, 3)
    expect(cache.get(current.key)?.previous?.image).toBe(first.image)
    const visible = [{ key: current.key, tile: cache.get(current.key) }]
    const change = new ChangePresentation(cache, () => 0)
    const frame = change.present(
      (view) => resolveVisible(cache, visible, 'page', 1, viewport, view, viewport),
      viewport
    )
    expect(frame.holding).toBe(false)
    expect(frame.presentation.incompleteContent).toBe(0)
    expect(cache.get(current.key)).toBeNull()
    expect(cache.size()).toBe(1)
    expect(cache.byteSize()).toBe(256 * 256 * 4)
    expect(first.image?.delete).toHaveBeenCalledTimes(1)
    expect(current.image?.delete).toHaveBeenCalledTimes(1)
    expect(fallback.image?.delete).not.toHaveBeenCalled()
    cache.clear()
    expect(first.image?.delete).toHaveBeenCalledTimes(1)
    expect(current.image?.delete).toHaveBeenCalledTimes(1)
    expect(fallback.image?.delete).toHaveBeenCalledTimes(1)
  })

  test('stands in for a changed area only with tiles drawn after the change', () => {
    const cache = new TileImageCache()
    cache.install(tileAt(1, 0, 0), 1)
    cache.invalidateBounds('page', { minX: 0, minY: 0, maxX: 256, maxY: 256 }, 2)
    const key = { pageId: 'page', level: 2, x: 0, y: 0 }
    const levels = cache.fallbackLevels('page', 2)
    expect(cache.fallbackCoverage(key, levels, null, 'latest')).toMatchObject({
      complete: true,
      beforeChange: true
    })
    expect(cache.fallbackCoverage(key, levels, null, 'current')).toBeNull()
    const redrawn = tileAt(1, 0, 0)
    cache.install(redrawn, 2)
    expect(cache.fallbackCoverage(key, levels, null, 'current')?.tiles[0]?.image).toBe(
      redrawn.image
    )
    // The view from before the change still draws what the level showed then.
    expect(cache.fallbackCoverage(key, levels, null, 'previous')?.tiles[0]?.image).not.toBe(
      redrawn.image
    )
    cache.clear()
  })

  test('shows another level from before a change where a tile was first drawn during it', () => {
    const cache = new TileImageCache()
    const pageCopy = tileAt(0.25, 0, 0)
    cache.install(pageCopy, 1)
    cache.invalidateBounds('page', { minX: 0, minY: 0, maxX: 10, maxY: 10 }, 2)
    const firstDrawn = tileAt(1, 0, 0)
    cache.install(firstDrawn, 2)
    const { key } = firstDrawn
    const resolve = (view: TileView) =>
      resolveVisible(cache, [{ key, tile: cache.get(key) }], 'page', 1, null, view)

    expect(resolve('latest').exact.map(({ tile }) => tile.image)).toEqual([firstDrawn.image])
    const before = resolve('previous')
    expect(before.exact).toEqual([])
    expect(before.fallback.flatMap(({ tiles }) => tiles.map((tile) => tile.image))).toEqual([
      pageCopy.image
    ])
    cache.clear()
  })

  test('does not hold the page from before a change where that leaves a hole', () => {
    const cache = new TileImageCache()
    const bounds = { minX: 0, minY: 0, maxX: 10, maxY: 10 }
    const outdated = tileAt(1, 0, 0)
    cache.install(outdated, 1)
    cache.invalidateBounds('page', { ...bounds, maxX: 1000 }, 2)
    const firstDrawn = tileAt(1, 1, 0)
    cache.install(firstDrawn, 2)
    const content = { minX: 0, minY: 0, maxX: 1024, maxY: 512 }
    const visible = [outdated.key, firstDrawn.key].map((key) => ({ key, tile: cache.get(key) }))
    const { presentation, holding } = new ChangePresentation(cache, () => 0).present(
      (view) => resolveVisible(cache, visible, 'page', 1, content, view),
      content
    )
    expect(holding).toBe(false)
    expect(presentation.exact.map(({ tile }) => tile.image)).toEqual([
      outdated.image,
      firstDrawn.image
    ])
    cache.clear()
  })

  test('shows a partly covered change rather than a bare page from before it', () => {
    const cache = new TileImageCache()
    const content = { minX: 0, minY: 0, maxX: 512, maxY: 512 }
    cache.invalidateBounds('page', content, 2)
    // One of the four finer tiles is drawn, all of them missing before the change.
    const finer = tileAt(2, 0, 0)
    cache.install(finer, 2)
    const key = { pageId: 'page', level: 1, x: 0, y: 0 }
    const { presentation, holding } = new ChangePresentation(cache, () => 0).present(
      (view) => resolveVisible(cache, [{ key, tile: null }], 'page', 1, content, view),
      content
    )
    expect(holding).toBe(false)
    expect(presentation.fallback.flatMap(({ tiles }) => tiles.map((tile) => tile.image))).toEqual([
      finer.image
    ])
    cache.clear()
  })

  test('does not go back to the page from before a change once it showed the change', () => {
    const cache = new TileImageCache()
    const content = { minX: 0, minY: 0, maxX: 1536, maxY: 512 }
    const [redrawn, waiting] = [tileAt(1, 0, 0), tileAt(1, 1, 0)]
    cache.install(redrawn, 1)
    cache.install(waiting, 1)
    cache.invalidateBounds('page', content, 2)
    const after = tileAt(1, 0, 0)
    cache.install(after, 2)
    const firstDrawn = tileAt(1, 2, 0)
    cache.install(firstDrawn, 2)
    const changes = new ChangePresentation(cache, () => 0)
    const present = (keys: TileKey[]) =>
      changes.present((view) => {
        const visible = keys.map((key) => ({ key, tile: cache.get(key) }))
        return resolveVisible(cache, visible, 'page', 1, content, view)
      }, content)

    expect(present([after.key, waiting.key, firstDrawn.key]).holding).toBe(false)
    // The view leaves the place that had no tile before the change, which is still being drawn.
    const { presentation, holding } = present([after.key, waiting.key])
    expect(holding).toBe(false)
    expect(presentation.exact.map(({ tile }) => tile.image)).toEqual([after.image, waiting.image])
    cache.clear()
  })

  test('layers nearer partial levels over the nearest level that covers the whole area', () => {
    const cache = new TileImageCache()
    cache.install(tileAt(2, 0, 0), 1)
    // One of four finer tiles still stands in for its quarter; the rest stays page colour.
    expect(
      cache
        .findFallback({ pageId: 'page', level: 1, x: 0, y: 0 }, cache.fallbackLevels('page', 1))
        ?.map((entry) => entry.key.x)
    ).toEqual([0])
    // A coarser level covering everything is drawn first, the partial finer one over it.
    cache.install(tileAt(0.25, 0, 0), 1)
    expect(
      cache
        .findFallback({ pageId: 'page', level: 1, x: 0, y: 0 }, cache.fallbackLevels('page', 1))
        ?.map((entry) => entry.key.level)
    ).toEqual([0.25, 2])
    cache.invalidateBounds('page', { minX: 0, minY: 0, maxX: 1024, maxY: 1024 }, 2)
    cache.install(tileAt(2, 0, 0), 2)
    cache.install(tileAt(2, 1, 0), 2)
    cache.install(tileAt(2, 0, 1), 2)
    cache.install(tileAt(2, 1, 1), 2)
    cache.install(tileAt(0.5, 0, 0), 2)
    // Both levels cover everything and sit one step away; the finer one wins the tie.
    const fallback = cache.findFallback(
      { pageId: 'page', level: 1, x: 0, y: 0 },
      cache.fallbackLevels('page', 1)
    )
    expect(fallback?.map((entry) => entry.key.level)).toEqual([2, 2, 2, 2])
  })

  test('passes over partial levels to the nearest one that covers the whole area', () => {
    const cache = new TileImageCache()
    // Two nearer levels each hold one tile over the area; only the coarsest covers it all.
    cache.install(tileAt(2, 0, 0), 1)
    cache.install(tileAt(4, 0, 0), 1)
    cache.install(tileAt(0.5, 1, 1), 1)
    cache.install(tileAt(0.125, 0, 0), 1)
    const fallback = cache.findFallback(
      { pageId: 'page', level: 1, x: 0, y: 0 },
      cache.fallbackLevels('page', 1)
    )
    // The complete level draws first; the two nearest partial levels layer over it, nearest last.
    expect(fallback?.map((entry) => entry.key.level)).toEqual([0.125, 4, 2])
  })

  test('a farther clipped level and two nearer partial levels still cover the whole tile', () => {
    const cache = new TileImageCache()
    cache.install(tileAt(0.125, 0, 0), 1)
    cache.invalidateBounds('page', { minX: 10, minY: 10, maxX: 40, maxY: 40 }, 2)
    cache.install(tileAt(2, 0, 0), 2)
    cache.install(tileAt(4, 0, 0), 2)
    cache.releaseHeld({ minX: 0, minY: 0, maxX: 512, maxY: 512 })
    const key = { pageId: 'page', level: 1, x: 0, y: 0 }
    const coverage = cache.fallbackCoverage(key, cache.fallbackLevels('page', 1))
    expect(coverage?.complete).toBe(true)
    expect(coverage?.tiles.map((entry) => entry.key.level)).toEqual([0.125, 4, 2])
    cache.clear()
  })

  test('counts evictions of the levels it is asked to watch', () => {
    const cache = new TileImageCache(3 * 256 * 256 * 4)
    cache.watchLevels(new Set([1]))
    cache.install(tileAt(1, 0, 0), 1)
    cache.install(tileAt(2, 0, 0), 1)
    cache.install(tileAt(2, 1, 0), 1)
    cache.install(tileAt(2, 2, 0), 1)
    // Each was used in the one frame there is.
    expect(cache.takeWatchedEvictions()).toEqual({ watched: 1, inUse: 1 })
    expect(cache.takeWatchedEvictions()).toEqual({ watched: 0, inUse: 0 })
    cache.install(tileAt(2, 3, 0), 1)
    expect(cache.takeWatchedEvictions()).toEqual({ watched: 0, inUse: 0 })
    cache.setBudget(256 * 256 * 4)
    expect(cache.size()).toBe(1)
    expect(cache.budget()).toBe(256 * 256 * 4)
  })

  test('ignores levels more than eight times finer, which would need dozens of tiles per hole', () => {
    const cache = new TileImageCache()
    cache.install(tileAt(16, 0, 0), 1)
    cache.install(tileAt(0.0625, 0, 0), 1)
    expect(cache.fallbackLevels('page', 1)).toEqual([0.0625])
    expect(cache.fallbackLevels('page', 4)).toEqual([16, 0.0625])
  })
})
