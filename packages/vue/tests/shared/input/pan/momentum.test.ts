import { describe, expect, test } from 'bun:test'

import { createPanMomentum, releaseVelocity } from '#vue/shared/input/pan/momentum'

function manualFrames() {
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
    run(time: number) {
      const callbacks = [...queue.values()]
      queue.clear()
      for (const callback of callbacks) callback(time)
    },
    get pending() {
      return queue.size
    }
  }
}

function flingFrom(samples: Array<[number, number]>, releaseAt: number) {
  const frames = manualFrames()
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
    expect(releaseVelocity(samples, 310)).toEqual({ vx: 0.4, vy: 0.2 })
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
    expect(ended.count).toBe(0)
    expect(frames.pending).toBe(0)
    expect(moves).toEqual([])
  })

  test('keeps panning in the swipe direction and slows to a stop', () => {
    const { frames, moves, flinging, ended } = flingFrom(
      [
        [0, 0],
        [20, 16],
        [40, 32]
      ],
      40
    )
    expect(flinging).toBeTrue()
    let time = 40
    while (frames.pending > 0 && time < 10_000) {
      time += 16
      frames.run(time)
    }
    expect(frames.pending).toBe(0)
    expect(ended.count).toBe(1)
    expect(moves.length).toBeGreaterThan(10)
    expect(moves.every(([dx, dy]) => dx > 0 && dy === 0)).toBeTrue()
    expect(moves[1][0]).toBeGreaterThan(moves.at(-1)?.[0] ?? Infinity)
    const total = moves.reduce((sum, [dx]) => sum + dx, 0)
    // 1.25 px/ms decaying at 0.998 per ms coasts about 1.25 / -ln(0.998) ≈ 624 px.
    expect(total).toBeGreaterThan(550)
    expect(total).toBeLessThan(630)
  })

  test('stops a fling when a new touch begins', () => {
    const { frames, moves, momentum, ended } = flingFrom(
      [
        [0, 0],
        [40, 32]
      ],
      32
    )
    frames.run(48)
    momentum.stop()
    momentum.stop()
    expect(frames.pending).toBe(0)
    expect(ended.count).toBe(1)
    expect(moves).toHaveLength(1)
  })
})
