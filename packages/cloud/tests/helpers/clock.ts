import { afterEach, beforeEach, setSystemTime } from 'bun:test'

import { MINUTE_MS } from '@open-pencil/std/timing'

/**
 * Holds the clock one second into the current minute for each test in the enclosing `describe`.
 * Rate-limit windows start on the minute (`#cloud/server/rate-limit/postgres`), so a test that
 * spends a budget would otherwise see it refilled when its requests straddle a minute boundary.
 */
export function holdClockInOneRateLimitWindow(): void {
  beforeEach(() => {
    setSystemTime(Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS + 1000)
  })
  afterEach(() => {
    setSystemTime()
  })
}
