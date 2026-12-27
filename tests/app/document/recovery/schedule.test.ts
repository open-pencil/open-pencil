import { describe, expect, test } from 'bun:test'

import { recoveryCopyDelay, type RecoveryCopyTiming } from '@/app/document/recovery/schedule'

const timing: RecoveryCopyTiming = { quietMs: 3000, maxWaitMs: 10_000, costSpacing: 10 }

describe('recovery copy timing', () => {
  test('a quick copy waits for a pause in editing', () => {
    expect(recoveryCopyDelay(1000, 1000, null, timing)).toBe(3000)
    expect(recoveryCopyDelay(5000, 1000, { started: 0, duration: 50 }, timing)).toBe(3000)
  })

  test('editing without a pause gets a copy once its first unsaved edit is old enough', () => {
    expect(recoveryCopyDelay(9000, 1000, null, timing)).toBe(2000)
    expect(recoveryCopyDelay(12_000, 1000, null, timing)).toBe(0)
  })

  test('a copy that took long keeps the next one waiting ten times as long', () => {
    // A copy of a large document took 4 s from 0, so the next starts no sooner than at 40 s, pause
    // or not.
    const last = { started: 0, duration: 4000 }
    expect(recoveryCopyDelay(5000, 5000, last, timing)).toBe(35_000)
    expect(recoveryCopyDelay(45_000, 5000, last, timing)).toBe(0)
    // Once that time has passed, it waits for a pause again.
    expect(recoveryCopyDelay(60_000, 60_000, last, timing)).toBe(3000)
  })
})
