import { describe, expect, mock, test } from 'bun:test'

import { asDouble } from '#core-tests/canvas/helpers'

import type { Image as CKImage } from '@open-pencil/canvaskit'

import { TileImageCache, type RenderedTile } from '#core/canvas/renderer/tiles'
import { ChangePresentation } from '#core/canvas/renderer/tiles/changes'
import { resolveVisible } from '#core/canvas/renderer/tiles/presentation'

function tile(x: number, size = 256): RenderedTile {
  const image = asDouble<CKImage>({
    width: () => size,
    height: () => size,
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

describe('held tile images', () => {
  test('keeps installing current tiles during repeated moves across a viewport edge', () => {
    const imageBytes = 512 * 512 * 4
    const cache = new TileImageCache()
    const rendered = () => tile(0, 512)
    const viewport = { minX: 0, minY: 0, maxX: 512, maxY: 256 }
    const images = [rendered()]
    const first = images[0]
    expect(cache.install(first, 1)).not.toBeNull()
    try {
      for (let step = 1; step <= 150; step++) {
        const x = 10 + step * 3
        cache.invalidateBounds(
          'page',
          { minX: x - 3, minY: 245, maxX: x + 12, maxY: 270 },
          step + 1
        )
        const next = rendered()
        images.push(next)
        const installed = cache.install(next, step + 1)
        expect(installed).not.toBeNull()
        expect(cache.byteSize()).toBeLessThanOrEqual(3 * imageBytes)
        cache.releaseHeld(viewport, true)
        expect(cache.get(first.key)?.image).toBe(next.image)
        expect(cache.byteSize()).toBeLessThanOrEqual(2 * imageBytes)
        expect(cache.get(first.key)?.previous?.edits?.pending.length).toBeGreaterThan(0)
        expect(cache.get(first.key)?.previous?.revealed).toHaveLength(1)
      }
    } finally {
      cache.clear()
    }
    for (const tile of images) expect(tile.image?.delete).toHaveBeenCalledTimes(1)
  })

  test('admits a current render if its previous image would exceed the byte budget', () => {
    const bytes = 256 * 256 * 4
    const cache = new TileImageCache(bytes)
    const bounds = { minX: 0, minY: 0, maxX: 512, maxY: 512 }
    const before = tile(0)
    const after = tile(0)
    cache.install(before, 1)
    cache.invalidateBounds('page', bounds, 2)
    expect(cache.install(after, 2)?.image).toBe(after.image)
    expect(cache.byteSize()).toBe(bytes)
    expect(cache.holdsPrevious()).toBe(true)
    expect(cache.get(after.key)?.previous?.missing).toBe(true)
    expect(before.image?.delete).toHaveBeenCalledTimes(1)
    cache.releaseHeld(bounds, false)
    expect(cache.get(after.key)?.previous?.missing).toBe(true)
    cache.releaseHeld(bounds)
    expect(cache.holdsPrevious()).toBe(false)
    cache.clear()
    expect(before.image?.delete).toHaveBeenCalledTimes(1)
    expect(after.image?.delete).toHaveBeenCalledTimes(1)
  })

  test('declines a render that cannot fit alone without deleting the held entry', () => {
    const cache = new TileImageCache(256 * 256 * 4)
    const before = tile(0)
    const large = {
      ...tile(0),
      image: asDouble<CKImage>({ width: () => 512, height: () => 512, delete: mock() })
    }
    cache.install(before, 1)
    cache.invalidateBounds('page', { minX: 0, minY: 0, maxX: 512, maxY: 512 }, 2)
    expect(cache.install(large, 2)).toBeNull()
    expect(cache.get(before.key)?.image).toBe(before.image)
    expect(cache.get(before.key)?.outdated).toBe(true)
    expect(before.image?.delete).not.toHaveBeenCalled()
    expect(large.image?.delete).toHaveBeenCalledTimes(1)
    cache.clear()
    expect(before.image?.delete).toHaveBeenCalledTimes(1)
    expect(large.image?.delete).toHaveBeenCalledTimes(1)
  })

  test('does not turn previously missing coverage into history while freeing textures', () => {
    const bytes = 256 * 256 * 4
    const cache = new TileImageCache(bytes)
    const bounds = { minX: 0, minY: 0, maxX: 512, maxY: 512 }
    const firstEdit = { minX: 0, minY: 0, maxX: 40, maxY: 40 }
    const laterEdit = { minX: 300, minY: 300, maxX: 340, maxY: 340 }
    const unrelated = { minX: 100, minY: 100, maxX: 150, maxY: 150 }
    cache.invalidateBounds('page', bounds, 1)
    const first = tile(0)
    cache.install(first, 1)
    cache.invalidateBounds('page', firstEdit, 2)
    const second = tile(0)
    cache.install(second, 2)
    cache.releaseHeld({ ...firstEdit, maxX: 20 })
    expect(cache.get(first.key)?.previous?.revealed).toHaveLength(1)
    const previous = () =>
      resolveVisible(
        cache,
        [{ key: first.key, tile: cache.get(first.key) }],
        'page',
        1,
        unrelated,
        'previous',
        unrelated
      )
    expect(previous().uncoveredContent).toBe(1)
    cache.invalidateBounds('page', laterEdit, 3)
    const third = tile(0)
    expect(cache.install(third, 3)?.image).toBe(third.image)
    expect(cache.get(first.key)?.previous?.missing).toBe(true)
    expect(previous().uncoveredContent).toBe(1)
    expect(cache.byteSize()).toBe(bytes)
    cache.clear()
    for (const rendered of [first, second, third])
      expect(rendered.image?.delete).toHaveBeenCalledTimes(1)
  })

  test('rejects an oversized replacement without losing either owned texture', () => {
    const bytes = 256 * 256 * 4
    const cache = new TileImageCache(2 * bytes)
    const bounds = { minX: 0, minY: 0, maxX: 512, maxY: 512 }
    const before = tile(0)
    const current = tile(0)
    const oversized = tile(0, 512)
    cache.install(before, 1)
    cache.invalidateBounds('page', bounds, 2)
    cache.install(current, 2)
    cache.invalidateBounds('page', bounds, 3)
    expect(cache.install(oversized, 3)).toBeNull()
    expect(cache.get(before.key)?.image).toBe(current.image)
    expect(cache.get(before.key)?.previous?.image).toBe(before.image)
    expect(cache.byteSize()).toBe(2 * bytes)
    expect(before.image?.delete).not.toHaveBeenCalled()
    expect(current.image?.delete).not.toHaveBeenCalled()
    expect(oversized.image?.delete).toHaveBeenCalledTimes(1)
    cache.clear()
    for (const rendered of [before, current, oversized]) {
      expect(rendered.image?.delete).toHaveBeenCalledTimes(1)
    }
  })

  test('frees already installed historical textures for current coverage', () => {
    const bytes = 256 * 256 * 4
    const cache = new TileImageCache(4 * bytes)
    const bounds = { minX: 0, minY: 0, maxX: 1024, maxY: 512 }
    const before = [tile(0), tile(1)]
    const after = [tile(0), tile(1)]
    for (const rendered of before) {
      cache.install(rendered, 1)
      cache.markShown(rendered.key)
    }
    cache.invalidateBounds('page', bounds, 2)
    for (const rendered of after) cache.install(rendered, 2)
    cache.watchLevels(new Set([1]))
    expect(cache.byteSize()).toBe(4 * bytes)
    const third = tile(2)
    expect(cache.install(third, 2)?.image).toBe(third.image)
    expect(cache.size()).toBe(3)
    expect(cache.byteSize()).toBe(4 * bytes)
    expect(cache.get(after[0].key)?.image).toBe(after[0].image)
    expect(cache.get(after[0].key)?.previous?.missing).toBe(true)
    expect(cache.get(after[1].key)?.image).toBe(after[1].image)
    expect(before[0].image?.delete).toHaveBeenCalledTimes(1)
    expect(before[1].image?.delete).not.toHaveBeenCalled()
    cache.setBudget(3 * bytes)
    expect(cache.size()).toBe(3)
    expect(cache.byteSize()).toBe(3 * bytes)
    expect(cache.get(after[1].key)?.previous?.missing).toBe(true)
    expect(before[1].image?.delete).toHaveBeenCalledTimes(1)
    for (const rendered of [...after, third]) expect(rendered.image?.delete).not.toHaveBeenCalled()
    cache.clear()
    for (const rendered of [...before, ...after, third]) {
      expect(rendered.image?.delete).toHaveBeenCalledTimes(1)
    }
  })

  test('freeing offscreen history does not promote that tile above the active frame', () => {
    const bytes = 256 * 256 * 4
    const cache = new TileImageCache(3 * bytes)
    const active = tile(0)
    const offscreen = tile(4)
    const updated = tile(4)
    const arriving = [tile(1), tile(2)]
    for (const rendered of [active, offscreen]) {
      cache.install(rendered, 1)
      cache.markShown(rendered.key)
    }
    cache.invalidateBounds('page', { minX: 2048, minY: 0, maxX: 2560, maxY: 512 }, 2)
    cache.install(updated, 2)
    cache.watchLevels(new Set([1]))
    cache.beginFrame()
    cache.get(active.key)
    for (const rendered of arriving) expect(cache.install(rendered, 2)).not.toBeNull()
    expect(cache.get(active.key)?.image).toBe(active.image)
    for (const rendered of arriving) expect(cache.get(rendered.key)?.image).toBe(rendered.image)
    expect(cache.get(offscreen.key)).toBeNull()
    expect(cache.byteSize()).toBe(3 * bytes)
    cache.clear()
    for (const rendered of [active, offscreen, updated, ...arriving])
      expect(rendered.image?.delete).toHaveBeenCalledTimes(1)
  })

  test('bounds genuinely distinct old pixels and does not hold an incomplete historical view', () => {
    const bytes = 256 * 256 * 4
    const cache = new TileImageCache()
    const bounds = { minX: 0, minY: 0, maxX: 1024, maxY: 512 }
    const images = [tile(0), tile(1)]
    const [first, neighbour] = images
    cache.install(first, 1)
    cache.install(neighbour, 1)
    for (let step = 1; step <= 3; step++) {
      // Every earlier strip changes again but is outside the new viewport, so its actual
      // previously presented pixels cannot be folded into the current image.
      cache.invalidateBounds('page', bounds, step + 1)
      const next = tile(0)
      images.push(next)
      expect(cache.install(next, step + 1)).not.toBeNull()
      cache.releaseHeld({ minX: (step - 1) * 100, minY: 0, maxX: step * 100, maxY: 512 })
      expect(cache.get(first.key)?.previous?.revealed).toHaveLength(step)
    }
    expect(cache.byteSize()).toBe(5 * bytes)
    cache.invalidateBounds('page', bounds, 5)
    const latest = tile(0)
    images.push(latest)
    expect(cache.install(latest, 5)?.image).toBe(latest.image)
    expect(cache.get(first.key)?.previous?.missing).toBe(true)
    expect(cache.byteSize()).toBe(2 * bytes)
    const changes = new ChangePresentation(cache, () => 0)
    const present = () =>
      changes.present(
        (view) =>
          resolveVisible(
            cache,
            [first.key, neighbour.key].map((key) => ({ key, tile: cache.get(key) })),
            'page',
            1,
            bounds,
            view,
            bounds
          ),
        bounds
      )
    // The neighbouring tile is still outdated; a complete previous lookup could
    // now mix the new tile with its neighbour from before this edit.
    const frame = present()
    expect(frame.holding).toBe(false)
    expect(frame.presentation.exact.map(({ tile }) => tile.image)).toEqual([
      latest.image,
      neighbour.image
    ])
    const updatedNeighbour = tile(1)
    images.push(updatedNeighbour)
    cache.install(updatedNeighbour, 5)
    expect(present().holding).toBe(false)
    expect(cache.byteSize()).toBe(2 * bytes)
    cache.clear()
    for (const rendered of images) expect(rendered.image?.delete).toHaveBeenCalledTimes(1)
  })
})
