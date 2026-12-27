import { describe, expect, test } from 'bun:test'

import {
  createPanMomentum,
  pannedAfterPinch,
  releaseVelocity
} from '#vue/shared/input/pan/momentum'

/** Display frames, run by hand from `now`. */
function manualFrames(start: number) {
  let now = start
  const queue = new Map<number, (time: number) => void>()
  let nextId = 1
  return {
    request(callback: (time: number) => void) {
      const id = nextId++
      queue.set(id, callback)
      return id
    },
    cancel(id: number) {
      queue.delete(id)
    },
    step(ms: number) {
      now += ms
      const callbacks = [...queue.values()]
      queue.clear()
      for (const callback of callbacks) callback(now)
    },
    get running() {
      return queue.size > 0
    }
  }
}

function flingFrom(samples: Array<[number, number]>, releaseAt: number) {
  const frames = manualFrames(releaseAt)
  const moves: Array<[number, number]> = []
  const ended = { count: 0 }
  const momentum = createPanMomentum((dx, dy) => moves.push([dx, dy]), {
    frames,
    onEnd: () => ended.count++
  })
  for (const [x, time] of samples) momentum.track(x, 0, time)
  const flinging = momentum.release(releaseAt)
  return { frames, moves, momentum, ended, flinging }
}

describe('pan momentum', () => {
  test('measures release velocity over the last moments of the swipe', () => {
    const samples = [
      { x: 0, y: 0, time: 0 },
      { x: 10, y: 0, time: 200 },
      { x: 30, y: 10, time: 250 },
      { x: 50, y: 20, time: 300 }
    ]
    expect(releaseVelocity(samples, 310)).toEqual({ vx: 400, vy: 200 })
  })

  test('does not fling when the finger stopped before lifting', () => {
    const { frames, moves, flinging, ended } = flingFrom(
      [
        [0, 0],
        [40, 40]
      ],
      200
    )
    expect(flinging).toBeFalse()
    expect(frames.running).toBeFalse()
    expect(ended.count).toBe(0)
    expect(moves).toEqual([])
  })

  test('glides in the swipe direction from the finger speed and slows to a stop', () => {
    // 0.5 px/ms, well under the speed cap.
    const { frames, moves, flinging, ended } = flingFrom(
      [
        [0, 0],
        [8, 16],
        [16, 32]
      ],
      40
    )
    expect(flinging).toBeTrue()
    for (let frame = 0; frame < 600 && frames.running; frame++) frames.step(16)
    expect(frames.running).toBeFalse()
    expect(ended.count).toBe(1)
    const steps = moves.filter(([dx]) => dx !== 0)
    expect(steps.length).toBeGreaterThan(20)
    expect(steps.every(([dx, dy]) => dx > 0 && dy === 0)).toBeTrue()
    // The first frame moves about as far as the finger did in one, about 8 px, then less.
    expect(steps[0][0]).toBeGreaterThan(6)
    expect(steps[0][0]).toBeLessThan(9)
    expect(steps[1][0]).toBeGreaterThan(steps.at(-1)?.[0] ?? Infinity)
    const total = moves.reduce((sum, [dx]) => sum + dx, 0)
    // 500 px/s for a 0.5 s time constant coasts 250 px.
    expect(total).toBeCloseTo(250, 0)
  })

  test('caps a flick at the fastest fling', () => {
    const { frames, moves } = flingFrom(
      [
        [0, 0],
        [400, 40]
      ],
      40
    )
    for (let frame = 0; frame < 600 && frames.running; frame++) frames.step(16)
    const total = moves.reduce((sum, [dx]) => sum + dx, 0)
    expect(total).toBeCloseTo(700, 0)
  })

  test('stops a fling when a new touch begins', () => {
    const { frames, moves, momentum, ended } = flingFrom(
      [
        [0, 0],
        [40, 32]
      ],
      32
    )
    frames.step(16)
    momentum.stop()
    momentum.stop()
    frames.step(16)
    expect(frames.running).toBeFalse()
    expect(ended.count).toBe(1)
    expect(moves.filter(([dx]) => dx !== 0)).toHaveLength(1)
  })
})

describe('a pan after a pinch', () => {
  const pinchEnd = { x: 100, y: 100, time: 1000 }

  test('does not count the last finger sliding off as the pinch lifts', () => {
    expect(pannedAfterPinch(pinchEnd, { x: 118, y: 110, time: 1080 })).toBeFalse()
  })

  test('counts a finger that kept panning on its own', () => {
    expect(pannedAfterPinch(pinchEnd, { x: 104, y: 100, time: 1250 })).toBeTrue()
  })

  test('counts a finger that moved well away from where the pinch ended', () => {
    expect(pannedAfterPinch(pinchEnd, { x: 140, y: 100, time: 1100 })).toBeTrue()
  })
})
