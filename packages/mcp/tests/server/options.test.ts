import { describe, expect, test } from 'bun:test'

import { startServer } from '#mcp/server'

describe('startServer option validation', () => {
  test('rejects an app wait timeout that is not a safe non-negative integer', async () => {
    await expect(startServer({ appWaitTimeoutMs: -1 })).rejects.toThrow(RangeError)
    await expect(startServer({ appWaitTimeoutMs: 1.5 })).rejects.toThrow(
      'appWaitTimeoutMs must be a safe integer'
    )
  })

  test('rejects an invalid session idle timeout', async () => {
    for (const sessionIdleTimeoutMs of [-1, Number.NaN, Infinity, 1.5, 2_147_483_648]) {
      await expect(startServer({ sessionIdleTimeoutMs })).rejects.toThrow(RangeError)
    }
  })
})
