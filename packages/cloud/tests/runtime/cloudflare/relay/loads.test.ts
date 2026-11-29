import { describe, expect, test } from 'bun:test'

import { asDouble } from '#cloud-tests/helpers/doubles'
import { durableRoomLoads, ROOM_LOAD_MARK_MS } from '#cloud/runtime/cloudflare/relay/loads'

/** Durable Object storage as far as the load record uses it. */
function memoryStorage() {
  const values = new Map<string, unknown>()
  return asDouble<DurableObjectStorage>({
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
    expect(await loads.begin('room')).toBe(0)
    expect(await loads.begin('room')).toBe(1)
    await loads.failed('room')
    expect(await loads.begin('room')).toBe(1)
    await loads.held('room')
    expect(await loads.begin('room')).toBe(0)
  })

  test('lets marks lapse an hour after the latest load began', async () => {
    let time = 0
    const loads = durableRoomLoads(memoryStorage(), () => time)
    await loads.begin('room')
    await loads.begin('room')
    time += ROOM_LOAD_MARK_MS - 1
    expect(await loads.begin('room')).toBe(2)
    time += ROOM_LOAD_MARK_MS
    expect(await loads.begin('room')).toBe(0)
  })
})
