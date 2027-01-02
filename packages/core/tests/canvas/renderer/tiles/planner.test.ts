import { describe, expect, mock, test } from 'bun:test'

import { asDouble } from '#core-tests/canvas/helpers'

import type { Image as CKImage } from '@open-pencil/canvaskit'

import {
  planTiles,
  TileImageCache,
  type RenderedTile,
  type TileKey,
  type TilePlanOptions,
  standInLookup
} from '#core/canvas/renderer/tiles'

function renderedTile(key: TileKey): RenderedTile {
  const image = asDouble<CKImage>({
    width: () => 256,
    height: () => 256,
    delete: mock()
  })
  return {
    key,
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

function rendered(x: number): RenderedTile {
  return renderedTile({ pageId: 'page', level: 1, x, y: 0 })
}

function baseOptions(overrides: Partial<TilePlanOptions> = {}): TilePlanOptions {
  return {
    pageId: 'page',
    level: 1,
    viewport: { minX: 0, minY: 0, maxX: 1024, maxY: 512 },
    overscanTiles: 0,
    navigationGeneration: 3,
    contentGeneration: 2,
    estimateCost: () => 1,
    ...overrides
  }
}

describe('tile planner', () => {
  test('classifies stale visible jobs before overscan', () => {
    const cache = new TileImageCache()
    cache.install(rendered(0), 1)
    cache.install(rendered(1), 2)
    const plan = planTiles(cache, baseOptions({ overscanTiles: 1 }))

    expect(plan.visible).toHaveLength(2)
    expect(plan.jobs.find((job) => job.key.x === 0)?.priority).toBe('visible')
    expect(plan.jobs.find((job) => job.key.x === 0)?.fallbackAvailable).toBe(true)
    expect(plan.jobs.some((job) => job.key.x === 1 && job.key.y === 0)).toBe(false)
    expect(plan.jobs.some((job) => job.priority === 'overscan')).toBe(false)
    cache.clear()
  })

  test('defers overscan until visible exact coverage is complete', () => {
    const cache = new TileImageCache()
    const options = baseOptions({ overscanTiles: 1 })
    const first = planTiles(cache, options)
    expect(first.jobs.some((job) => job.priority === 'overscan')).toBe(false)

    for (const { key } of first.visible) cache.install(renderedTile(key), options.contentGeneration)
    const covered = planTiles(cache, options)
    expect(covered.jobs.some((job) => job.priority === 'overscan')).toBe(true)
    cache.clear()
  })

  test('marks visible holes mandatory and carries generations', () => {
    const cache = new TileImageCache()
    const plan = planTiles(
      cache,
      baseOptions({
        level: 2,
        viewport: { minX: 0, minY: 0, maxX: 128, maxY: 128 },
        navigationGeneration: 5,
        contentGeneration: 7,
        estimateCost: () => 12
      })
    )

    expect(plan.jobs).toHaveLength(1)
    expect(plan.jobs[0]).toMatchObject({
      priority: 'mandatory',
      fallbackAvailable: false,
      navigationGeneration: 5,
      contentGeneration: 7,
      estimatedCost: 12
    })
  })

  test('while navigating, makes only the holes no other level stands in for mandatory', () => {
    const cache = new TileImageCache()
    // A level 1 tile covers the left half of the level 2 viewport.
    cache.install(rendered(0), 2)
    const options = (navigating: boolean) =>
      baseOptions({
        level: 2,
        viewport: { minX: 0, minY: 0, maxX: 1024, maxY: 256 },
        globalFallbackAvailable: !navigating,
        visibleFallback: standInLookup(cache, 'page', 2, null)
      })
    const priorities = (navigating: boolean) =>
      planTiles(cache, options(navigating)).jobs.map((job) => [job.key.x, job.priority] as const)

    expect(new Map(priorities(true))).toEqual(
      new Map([
        [0, 'visible'],
        [1, 'visible'],
        [2, 'mandatory'],
        [3, 'mandatory']
      ])
    )
    // Idle frames always make progress, so no hole needs to be mandatory.
    expect(priorities(false).every(([, priority]) => priority === 'visible')).toBe(true)
    cache.clear()
  })

  test('while navigating, a picture from before a change stands in, unless it leaves a hole', () => {
    const cache = new TileImageCache()
    const key = { pageId: 'page', level: 1, x: 0, y: 0 }
    const priorities = () =>
      planTiles(
        cache,
        baseOptions({
          viewport: { minX: 0, minY: 0, maxX: 512, maxY: 512 },
          globalFallbackAvailable: false,
          visibleFallback: standInLookup(cache, 'page', 1, null)
        })
      ).jobs.map((job) => job.priority)

    // One of the four finer tiles covers only a quarter of the missing one.
    cache.install(renderedTile({ ...key, level: 2 }), 1)
    expect(priorities()).toEqual(['mandatory'])
    cache.install(renderedTile({ ...key, level: 0.5 }), 1)
    cache.invalidateBounds('page', { minX: 0, minY: 0, maxX: 512, maxY: 512 }, 2)
    expect(priorities()).toEqual(['visible'])
    cache.clear()
  })

  test('fragmented retired coverage stands in only when other levels fill its holes', () => {
    const cache = new TileImageCache()
    const key = { pageId: 'page', level: 1, x: 0, y: 0 }
    const viewport = { minX: 0, minY: 0, maxX: 512, maxY: 512 }
    const standsIn = () => standInLookup(cache, 'page', 1, viewport)(key)
    cache.install(renderedTile(key), 1)
    // 120 one-unit diagonal moves build a staircase of nonmergeable regions, while
    // the entire swept rectangle stays inside the 256-world-unit finer tile.
    for (let i = 0; i < 120; i++) {
      for (const n of [i, i + 1]) {
        cache.invalidateBounds(
          'page',
          { minX: 10 + n, minY: 10 + n, maxX: 40 + n, maxY: 35 + n },
          i + 2
        )
      }
      cache.releaseHeld(viewport)
    }
    expect(standsIn()).toBe(false)
    // This one finer tile is not a full stand-in, but fills every hole in the exact tile.
    cache.install(renderedTile({ ...key, level: 2 }), 121)
    expect(standsIn()).toBe(true)
    cache.invalidateBounds('page', { minX: 300, minY: 300, maxX: 320, maxY: 320 }, 122)
    cache.releaseHeld(viewport)
    expect(standsIn()).toBe(false)
    cache.clear()
  })

  test('a tile that lacks only a sharper image stands in for itself, until an edit reaches it', () => {
    const cache = new TileImageCache()
    const key = { pageId: 'page', level: 1, x: 0, y: 0 }
    const bounds = { minX: 0, minY: 0, maxX: 512, maxY: 512 }
    const standsIn = () => standInLookup(cache, 'page', 1, null, 'unedited')(key)
    expect(standsIn()).toBe(false)
    cache.install(renderedTile(key), 1)
    cache.invalidateBounds('page', bounds, 2, 'refinement')
    expect(standsIn()).toBe(true)
    cache.invalidateBounds('page', bounds, 3)
    expect(standsIn()).toBe(false)
    cache.clear()
  })

  test('plans the coarse backdrop only once the visible level and its overscan are complete', () => {
    const cache = new TileImageCache()
    cache.install(rendered(0), 2)
    const backdrop = { level: 0.25, overscanTiles: 1 }
    const pending = planTiles(cache, baseOptions({ overscanTiles: 1, backdrop }))
    expect(pending.jobs.every((job) => job.key.level === 1)).toBe(true)

    cache.install(rendered(1), 2)
    for (const x of [-1, 2]) cache.install(renderedTile({ pageId: 'page', level: 1, x, y: 0 }), 2)
    for (const x of [-1, 0, 1, 2]) {
      for (const y of [-1, 1]) cache.install(renderedTile({ pageId: 'page', level: 1, x, y }), 2)
    }
    const settled = planTiles(cache, baseOptions({ overscanTiles: 1, backdrop }))
    expect(settled.jobs.length).toBeGreaterThan(0)
    expect(settled.jobs.every((job) => job.key.level === 0.25)).toBe(true)
    expect(settled.jobs.every((job) => job.priority === 'overscan')).toBe(true)
    expect(settled.jobs.every((job) => job.fallbackAvailable)).toBe(true)
    cache.clear()
  })

  test('plans downsample jobs for every tile whose four finer tiles are fresh, one level per frame', () => {
    const cache = new TileImageCache()
    for (const x of [0, 1, 2, 3])
      for (const y of [0, 1]) cache.install(renderedTile({ pageId: 'page', level: 1, x, y }), 2)
    const pyramid = planTiles(
      cache,
      baseOptions({ viewport: { minX: 0, minY: 0, maxX: 1024, maxY: 512 }, pyramid: { levels: 3 } })
    )
    expect(
      pyramid.jobs.map((job) => `${job.kind}:${job.key.level}:${job.key.x}:${job.key.y}`).sort()
    ).toEqual(['downsample:0.5:0:0', 'downsample:0.5:1:0'])
    for (const job of pyramid.jobs) cache.install(renderedTile(job.key), 2)
    const next = planTiles(
      cache,
      baseOptions({ viewport: { minX: 0, minY: 0, maxX: 1024, maxY: 512 }, pyramid: { levels: 3 } })
    )
    // Two level-0.5 tiles side by side are only half of a level-0.25 tile, so nothing more builds.
    expect(next.jobs).toEqual([])
    cache.clear()
  })

  test('orders visible jobs from the viewport centre outward', () => {
    const cache = new TileImageCache()
    const plan = planTiles(
      cache,
      baseOptions({ viewport: { minX: 0, minY: 0, maxX: 1280, maxY: 256 } })
    )
    expect(plan.jobs.map((job) => job.key.x)).toEqual([1, 0, 2])
    cache.clear()
  })

  test('plans the whole page at its coarse level once the visible tiles are fresh', () => {
    const cache = new TileImageCache()
    const pageBackdrop = { level: 0.25, bounds: { minX: 0, minY: 0, maxX: 3000, maxY: 1500 } }
    const pending = planTiles(cache, baseOptions({ overscanTiles: 1, pageBackdrop }))
    expect(pending.jobs.every((job) => job.key.level === 1)).toBe(true)
    cache.install(rendered(0), 2)
    cache.install(rendered(1), 2)
    const page = planTiles(cache, baseOptions({ overscanTiles: 1, pageBackdrop }))
    expect(page.jobs.length).toBe(2 * 1)
    expect(page.jobs.every((job) => job.key.level === 0.25 && job.priority === 'overscan')).toBe(
      true
    )
    cache.clear()
  })
})
