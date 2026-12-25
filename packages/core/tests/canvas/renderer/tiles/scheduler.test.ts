import { describe, expect, test } from 'bun:test'

import { TileScheduler, type TileJob } from '#core/canvas/renderer/tiles'
import { emptyTileSchedulerMetrics } from '#core/canvas/renderer/tiles/scheduler'

function job(x: number, priority: TileJob['priority'], options: Partial<TileJob> = {}): TileJob {
  return {
    key: { pageId: 'page', level: 1, x, y: 0 },
    navigationGeneration: 1,
    contentGeneration: 1,
    priority,
    fallbackAvailable: false,
    estimatedCost: 1,
    ...options
  }
}

describe('tile scheduler', () => {
  test('runs mandatory holes before visible refresh and overscan', () => {
    let clock = 0
    const scheduler = new TileScheduler({ budgetMs: 5, now: () => clock })
    scheduler.setGeneration(1, 1)
    scheduler.enqueue([job(2, 'overscan'), job(1, 'visible'), job(0, 'mandatory')])
    const order: number[] = []
    const metrics = scheduler.runFrame((item) => {
      order.push(item.key.x)
      clock += 2
      return { renderMs: 2, overBudget: false }
    })

    expect(order).toEqual([0, 1, 2])
    expect(metrics.mandatoryCompleted).toBe(1)
    expect(metrics.interruptibleCompleted).toBe(2)
  })

  test('stops interruptible work at the deadline', () => {
    let clock = 0
    const scheduler = new TileScheduler({ budgetMs: 4, now: () => clock })
    scheduler.setGeneration(1, 1)
    scheduler.enqueue([job(0, 'visible'), job(1, 'visible'), job(2, 'overscan')])
    const first = scheduler.runFrame(() => {
      clock += 3
      return { renderMs: 3, overBudget: false }
    })

    expect(first.interruptibleCompleted).toBe(2)
    expect(first.remaining).toBe(1)
    expect(scheduler.pending()).toBe(1)
  })

  test('gives matching jobs time of their own after visible work took the budget', () => {
    let clock = 0
    const scheduler = new TileScheduler({ budgetMs: 4, now: () => clock })
    scheduler.setGeneration(1, 1)
    const pageCopy = { pageId: 'page', level: 0.5, y: 0 }
    scheduler.enqueue([
      job(0, 'visible'),
      job(1, 'visible'),
      job(2, 'visible'),
      job(3, 'overscan', { key: { ...pageCopy, x: 3 } }),
      job(4, 'overscan', { key: { ...pageCopy, x: 4 } })
    ])
    const order: number[] = []
    const execute = (item: TileJob) => {
      order.push(item.key.x)
      clock += 3
      return { renderMs: 3, overBudget: false }
    }
    const metrics = scheduler.runFrame(execute)
    expect(order).toEqual([0, 1])

    scheduler.runMatching((item) => item.key.level === 0.5, execute, 10, metrics)
    expect(order).toEqual([0, 1, 3, 4])
    expect(metrics.interruptibleCompleted).toBe(4)
    expect(metrics.remaining).toBe(1)

    // The visible job left over is still queued for the next frame.
    scheduler.runFrame(execute)
    expect(order).toEqual([0, 1, 3, 4, 2])
  })

  test('keeps the other jobs queued when a matching one throws', () => {
    const scheduler = new TileScheduler({ budgetMs: 4, now: () => 0 })
    scheduler.setGeneration(1, 1)
    scheduler.enqueue([job(0, 'visible'), job(1, 'overscan')])
    expect(() =>
      scheduler.runMatching(
        (item) => item.priority === 'overscan',
        () => {
          throw new Error('lost surface')
        },
        10,
        emptyTileSchedulerMetrics()
      )
    ).toThrow('lost surface')
    const order: number[] = []
    scheduler.runFrame((item) => {
      order.push(item.key.x)
      return { renderMs: 0, overBudget: false }
    })
    expect(order[0]).toBe(0)
  })

  test('runs one estimated over-budget fallback refresh and keeps later work queued', () => {
    let clock = 0
    const scheduler = new TileScheduler({ budgetMs: 5, now: () => clock })
    scheduler.setGeneration(1, 1)
    scheduler.enqueue([
      job(0, 'visible', { fallbackAvailable: true, estimatedCost: 10 }),
      job(1, 'visible', { fallbackAvailable: true, estimatedCost: 10 })
    ])
    const metrics = scheduler.runFrame(() => {
      clock += 8
      return { renderMs: 8, overBudget: true }
    })

    expect(metrics.interruptibleCompleted).toBe(1)
    expect(metrics.overBudgetJobs).toBe(1)
    expect(metrics.remaining).toBe(1)
  })

  test('spreads multiple mandatory holes across frames after an over-budget job', () => {
    let clock = 0
    const scheduler = new TileScheduler({ budgetMs: 5, now: () => clock })
    scheduler.setGeneration(1, 1)
    scheduler.enqueue([job(0, 'mandatory'), job(1, 'mandatory')])
    const metrics = scheduler.runFrame(() => {
      clock += 8
      return { renderMs: 8, overBudget: true }
    })

    expect(metrics.mandatoryCompleted).toBe(1)
    expect(metrics.remaining).toBe(1)
  })

  test('allows a mandatory visible hole and reports deadline overrun', () => {
    let clock = 0
    const scheduler = new TileScheduler({ budgetMs: 5, now: () => clock })
    scheduler.setGeneration(1, 1)
    scheduler.enqueue([job(0, 'mandatory', { estimatedCost: 12 })])
    const metrics = scheduler.runFrame(() => {
      clock += 12
      return { renderMs: 12, overBudget: true }
    })

    expect(metrics.mandatoryCompleted).toBe(1)
    expect(metrics.overBudgetJobs).toBe(1)
    expect(metrics.deadlineOverrunMs).toBe(7)
  })

  test('uses the measured deadline rather than an arbitrary cheap-job cap', () => {
    let now = 0
    const scheduler = new TileScheduler({ budgetMs: 5, maximumJobsPerFrame: 32, now: () => now })
    scheduler.setGeneration(1, 1)
    scheduler.enqueue(
      Array.from({ length: 40 }, (_, x) =>
        job(x, 'visible', { fallbackAvailable: true, estimatedCost: 0.2 })
      )
    )

    const metrics = scheduler.runFrame(() => {
      now += 0.2
      return { renderMs: 0.2, overBudget: false }
    })

    expect(metrics.interruptibleCompleted).toBe(24)
    expect(metrics.remaining).toBe(16)
    expect(metrics.deadlineOverrunMs).toBe(0)
  })
  test('clears queued work explicitly for same-generation structural replacement', () => {
    const scheduler = new TileScheduler({ budgetMs: 5, now: () => 0 })
    scheduler.setGeneration(1, 1)
    scheduler.enqueue([job(0, 'visible'), job(1, 'visible')])

    expect(scheduler.clear()).toBe(2)
    expect(scheduler.pending()).toBe(0)
  })

  test('cancels queued work from obsolete navigation generations', () => {
    const scheduler = new TileScheduler({ budgetMs: 5, now: () => 0 })
    scheduler.setGeneration(1, 1)
    scheduler.enqueue([job(0, 'visible'), job(1, 'visible')])
    expect(scheduler.setGeneration(2, 1)).toBe(2)

    expect(scheduler.pending()).toBe(0)
  })
})

test('a moving frame skips dear jobs ahead of an affordable one and keeps them queued', () => {
  const executed: string[] = []
  let time = 0
  const scheduler = new TileScheduler({ now: () => time, budgetMs: 2 })
  const job = (x: number, estimatedCost: number) => ({
    key: { pageId: 'page', level: 1, x, y: 0 },
    navigationGeneration: 0,
    contentGeneration: 0,
    priority: 'visible' as const,
    fallbackAvailable: true,
    estimatedCost
  })
  scheduler.enqueue([job(0, 20), job(1, 20), job(2, 3)])
  const metrics = scheduler.runFrame(
    (candidate) => {
      executed.push(`${candidate.key.x}`)
      time += candidate.estimatedCost
      return { renderMs: candidate.estimatedCost, overBudget: candidate.estimatedCost > 2 }
    },
    2,
    8
  )
  expect(executed).toEqual(['2'])
  expect(metrics.interruptibleCompleted).toBe(1)
  expect(metrics.skippedWithFallback).toBe(2)
  expect(scheduler.pending()).toBe(2)
})

test('a moving frame leaves a dear tile outside the view for later, drawn before or not', () => {
  const scheduler = new TileScheduler({ budgetMs: 2, now: () => 0 })
  scheduler.setGeneration(1, 1)
  scheduler.enqueue([job(0, 'overscan', { fallbackAvailable: false, estimatedCost: 40 })])
  const drawn: number[] = []
  const draw = (item: TileJob) => {
    drawn.push(item.key.x)
    return { renderMs: 40, overBudget: true }
  }

  scheduler.runFrame(draw, 2, 4)
  expect(drawn).toEqual([])
  expect(scheduler.pending()).toBe(1)
  // Once the view rests, no first job is too dear.
  scheduler.runFrame(draw)
  expect(drawn).toEqual([0])
})

test('a deferred job stays first and ends the frame', () => {
  let time = 0
  const scheduler = new TileScheduler({ now: () => time, budgetMs: 5 })
  const job = (x: number) => ({
    key: { pageId: 'page', level: 1, x, y: 0 },
    navigationGeneration: 0,
    contentGeneration: 0,
    priority: 'visible' as const,
    fallbackAvailable: true,
    estimatedCost: 1
  })
  scheduler.enqueue([job(0), job(1)])
  let calls = 0
  const first = scheduler.runFrame((candidate, remainingMs) => {
    calls++
    expect(remainingMs).toBeGreaterThan(0)
    time += 5
    return { renderMs: 5, overBudget: false, deferred: candidate.key.x === 0 }
  })
  expect(calls).toBe(1)
  expect(first.deferredJobs).toBe(1)
  expect(first.interruptibleCompleted).toBe(0)
  expect(scheduler.pending()).toBe(2)
  time = 0
  const second = scheduler.runFrame(() => {
    time += 1
    return { renderMs: 1, overBudget: false, deferred: false }
  })
  expect(second.interruptibleCompleted).toBe(2)
})
