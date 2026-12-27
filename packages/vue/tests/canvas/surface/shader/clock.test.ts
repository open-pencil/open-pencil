import { describe, expect, test } from 'bun:test'

import {
  advanceShaderClock,
  createShaderClock,
  holdShaderClock
} from '#vue/canvas/surface/shader/clock'

describe('shader clock', () => {
  test('advances by the time between the frames it draws', () => {
    const clock = createShaderClock()
    expect(advanceShaderClock(clock, 1000)).toBe(0)
    expect(advanceShaderClock(clock, 1500)).toBe(0.5)
    expect(advanceShaderClock(clock, 3500)).toBe(2)
    expect(clock.elapsed).toBe(2.5)
  })

  test('jumps a new renderer to where the player it replaces had got to', () => {
    const clock = createShaderClock(4)
    expect(advanceShaderClock(clock, 9000)).toBe(4)
    expect(clock.elapsed).toBe(4)
    expect(advanceShaderClock(clock, 9250)).toBe(0.25)
    expect(clock.elapsed).toBe(4.25)
  })

  test('stands still while held, and goes on from there once it draws again', () => {
    const clock = createShaderClock()
    advanceShaderClock(clock, 1000)
    advanceShaderClock(clock, 2000)
    holdShaderClock(clock)
    expect(advanceShaderClock(clock, 11000)).toBe(0)
    expect(clock.elapsed).toBe(1)
    expect(advanceShaderClock(clock, 11500)).toBe(0.5)
    expect(clock.elapsed).toBe(1.5)
  })

  test('a held clock that never drew still jumps to its starting point', () => {
    const clock = createShaderClock(3)
    holdShaderClock(clock)
    expect(advanceShaderClock(clock, 5000)).toBe(3)
    expect(advanceShaderClock(clock, 6000)).toBe(1)
  })
})
