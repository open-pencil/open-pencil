import { describe, expect, test } from 'bun:test'

import { createDeferred } from '@open-pencil/std/async'

import { generatorsSettled, trackGeneratorRefresh } from '@/app/ai/generation/settled'

describe('generatorsSettled', () => {
  test('waits for the latest refresh, not one a newer refresh replaced', async () => {
    const slow = createDeferred<undefined>()
    const fast = createDeferred<undefined>()
    void trackGeneratorRefresh(slow.promise)
    let settled = false
    const waiting = (async () => {
      await generatorsSettled()
      settled = true
    })()
    void trackGeneratorRefresh(fast.promise)
    fast.resolve(undefined)
    await waiting
    expect(settled).toBe(true)
    slow.resolve(undefined)
  })

  test('waits while a refresh is under way', async () => {
    const work = createDeferred<undefined>()
    void trackGeneratorRefresh(work.promise)
    let settled = false
    const waiting = (async () => {
      await generatorsSettled()
      settled = true
    })()
    await Promise.resolve(undefined)
    expect(settled).toBe(false)
    work.resolve(undefined)
    await waiting
    expect(settled).toBe(true)
  })
})
