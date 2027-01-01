import { describe, expect, test } from 'bun:test'

import { durableRoomLoads, ROOM_LOAD_MARK_MS } from '#cloud/runtime/cloudflare/relay/loads'

import { asDouble } from '@open-pencil/test-support/doubles'

/** Durable Object storage as far as the load record uses it. */
function memoryStorage() {
  const values = new Map<string, unknown>()
  return asDouble<Parameters<typeof durableRoomLoads>[0]>({
    get: async (key: string) => values.get(key),
    put: async (key: string, value: unknown) => {
      values.set(key, value)
    },
    delete: async (key: string) => values.delete(key),
    sync: async () => undefined
  })
}

describe('Durable Object room load marks', () => {
  test('counts the loads begun and not held, and forgets them once one holds', async () => {
    const loads = durableRoomLoads(memoryStorage())
    await loads.begin('room')
    await loads.begin('room')
    expect(await loads.unheld('room')).toBe(2)
    await loads.failed('room')
    expect(await loads.unheld('room')).toBe(1)
    await loads.held('room')
    expect(await loads.unheld('room')).toBe(0)
  })

  test('lets marks lapse an hour after the latest load began', async () => {
    let time = 0
    const loads = durableRoomLoads(memoryStorage(), () => time)
    await loads.begin('room')
    await loads.begin('room')
    time += ROOM_LOAD_MARK_MS - 1
    expect(await loads.unheld('room')).toBe(2)
    time += 1
    expect(await loads.unheld('room')).toBe(0)
  })

  test('keeps the time marks lapse from when a failed load takes its mark back', async () => {
    let time = 0
    const loads = durableRoomLoads(memoryStorage(), () => time)
    await loads.begin('room')
    await loads.begin('room')
    time += ROOM_LOAD_MARK_MS / 2
    await loads.failed('room')
    time += ROOM_LOAD_MARK_MS / 2
    expect(await loads.unheld('room')).toBe(0)
  })
})
