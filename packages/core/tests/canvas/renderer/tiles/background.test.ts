import { describe, expect, test } from 'bun:test'

import { BackgroundSchedule } from '#core/canvas/renderer/tiles/background'
import { TileImageCache } from '#core/canvas/renderer/tiles/cache'

const PAGE_COPY = 0.5

describe('background stages the cache has no room for', () => {
  function crowdedByPageCopy() {
    const clock = { time: 1000 }
    const cache = new TileImageCache(100)
    const schedule = new BackgroundSchedule(() => clock.time)
    expect(schedule.due(0, cache, PAGE_COPY)).toBe('all')
    schedule.evicted(PAGE_COPY, { watched: 1, inUse: 1 })
    // Nothing changed, so another attempt would evict the same tiles again.
    expect(schedule.due(0, cache, PAGE_COPY)).toBe('none')
    expect(schedule.waiting).toBe(false)
    return { cache, clock, schedule }
  }

  test('tries the page copy once more after the next edit', () => {
    const { cache, clock, schedule } = crowdedByPageCopy()
    const editedAt = clock.time
    expect(schedule.due(editedAt, cache, PAGE_COPY)).toBe('none')
    expect(schedule.waiting).toBe(true)
    clock.time += 300
    expect(schedule.due(editedAt, cache, PAGE_COPY)).toBe('page-copy')
    schedule.evicted(PAGE_COPY, { watched: 1, inUse: 1 })
    expect(schedule.due(editedAt, cache, PAGE_COPY)).toBe('none')
  })

  test('tries every stage again in a resized cache', () => {
    const { cache, schedule } = crowdedByPageCopy()
    cache.setBudget(200)
    expect(schedule.due(0, cache, PAGE_COPY)).toBe('all')
  })
})
