import { expect, test } from 'bun:test'

import {
  intersectRegions,
  regionsCover,
  rememberTileEdit,
  retireTileEdits,
  subtractRegions
} from '#core/canvas/renderer/tiles/edited-regions'
import { tileWorldBounds, type TileWorldBounds } from '#core/canvas/renderer/tiles/geometry'

function area(bounds: TileWorldBounds): number {
  return (bounds.maxX - bounds.minX) * (bounds.maxY - bounds.minY)
}

function total(regions: readonly TileWorldBounds[]): number {
  return regions.reduce((sum, region) => sum + area(region), 0)
}

test('incremental retirement partitions coverage over hundreds of diagonal moves', () => {
  for (const level of [0.125, 0.25, 0.5, 0.7, 1, 2]) {
    const key = { pageId: 'page', level, x: 0, y: 0 }
    const tile = tileWorldBounds(key)
    const edits = rememberTileEdit(undefined, key, { minX: 20, minY: 20, maxX: 220, maxY: 170 })
    if (!edits) throw new Error('the initial edit must reach the tile')
    const shown = { minX: 0, minY: 0, maxX: 1000, maxY: 1000 }
    const retired: TileWorldBounds[] = []
    for (let i = 0; i <= 320; i++) {
      // Both old and new positions can overlap, and some levels stop intersecting as it moves.
      for (const n of [i, i + 1]) {
        const bounds = { minX: 20 + n, minY: 20 + n, maxX: 220 + n, maxY: 170 + n }
        if (bounds.minX < tile.maxX && bounds.minY < tile.maxY) rememberTileEdit(edits, key, bounds)
      }
      for (const part of retireTileEdits(edits, shown)) retired.push(part)
      if (i === 120 || i === 300 || i === 320) {
        // Independent slow rectangle subtraction is the geometry oracle, not the hot path.
        const expected = subtractRegions([tile], retired)
        expect(total(edits.available)).toBeCloseTo(total(expected), 5)
        expect(regionsCover(tile, edits.available.concat(edits.retired))).toBe(true)
        expect(total(edits.available) + total(edits.retired)).toBeCloseTo(area(tile), 5)
        expect(subtractRegions(edits.available, expected)).toEqual([])
        expect(subtractRegions(expected, edits.available)).toEqual([])
        // An unrelated corner stays available, rather than retiring the entire tile.
        const untouched = { minX: 0, minY: 0, maxX: 1, maxY: 1 }
        expect(intersectRegions(edits.available, untouched)).toEqual([untouched])
      }
    }
  }
})

test('retirement keeps the unseen part of the sampling footprint pending until presented', () => {
  const key = { pageId: 'page', level: 0.25, x: 0, y: 0 }
  const bounds = { minX: 101, minY: 101, maxX: 201, maxY: 201 }
  const edits = rememberTileEdit(undefined, key, bounds)
  if (!edits) throw new Error('the edit must reach the tile')
  const shown = { minX: 0, minY: 0, maxX: 150, maxY: 512 }
  retireTileEdits(edits, shown)
  expect(edits.retired).toEqual([{ minX: 98, minY: 98, maxX: 150, maxY: 206 }])
  expect(edits.pending).toEqual([{ minX: 150, minY: 98, maxX: 206, maxY: 206 }])
  expect(intersectRegions(edits.available, edits.pending[0] ?? bounds)).toEqual(edits.pending)
  retireTileEdits(edits, tileWorldBounds(key))
  expect(edits.pending).toEqual([])
  expect(edits.retired).toEqual([{ minX: 98, minY: 98, maxX: 206, maxY: 206 }])
})

test('coverage sweep agrees with subtraction for overlapping, touching and missing regions', () => {
  const bounds = { minX: 0, minY: 0, maxX: 3, maxY: 3 }
  const cells = Array.from({ length: 9 }, (_, i) => ({
    minX: i % 3,
    minY: Math.floor(i / 3),
    maxX: (i % 3) + 1,
    maxY: Math.floor(i / 3) + 1
  }))
  for (let mask = 0; mask < 2 ** cells.length; mask++) {
    const parts = cells.filter((_, i) => (mask & (1 << i)) !== 0)
    expect(regionsCover(bounds, parts)).toBe(subtractRegions([bounds], parts).length === 0)
  }
  const rects: TileWorldBounds[] = []
  for (let y = -1; y < 3; y++)
    for (let x = -1; x < 3; x++)
      for (let bottom = y + 1; bottom <= 4; bottom++)
        for (let right = x + 1; right <= 4; right++)
          rects.push({ minX: x, minY: y, maxX: right, maxY: bottom })
  for (const a of rects) {
    for (const b of rects) {
      const parts = [a, b]
      expect(regionsCover(bounds, parts)).toBe(subtractRegions([bounds], parts).length === 0)
    }
  }
})
