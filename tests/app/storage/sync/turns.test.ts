import { afterEach, describe, expect, test } from 'bun:test'

import { createDeferred, createMutex } from '@open-pencil/std/async'

import type { StorageLocation } from '@/app/integrations/storage'
import { kickSyncEngine, persistStorageCanvasLocally } from '@/app/storage/sync'
import { setEngineTurnsForTests } from '@/app/storage/sync/turns'

import { drainStorageSync as drain, useRevisionedStorage } from '#tests/helpers/storage/revisions'
import { restoreOnline, setOnline } from '#tests/helpers/storage/windows'

const location: StorageLocation = {
  providerId: 'test-provider',
  profileId: 'server-a',
  containerId: 'workspace-1'
}

const { installed } = useRevisionedStorage(location)

/** The turns two windows' engines share, as the device's lock gives them; and how many asked. */
function sharedTurns() {
  const lock = createMutex()
  const requested = createDeferred<undefined>()
  let asked = 0
  setEngineTurnsForTests((pump) => {
    asked++
    requested.resolve(undefined)
    return lock.run(pump)
  })
  return { lock, requested: requested.promise, asked: () => asked }
}

afterEach(() => {
  setEngineTurnsForTests(null)
  restoreOnline()
})

describe('engines of several windows', () => {
  test('send nothing while another window’s engine has its turn, then send in theirs', async () => {
    const turns = sharedTurns()
    // Another window's engine is pumping.
    const release = await turns.lock.acquire()
    setOnline(false)
    await persistStorageCanvasLocally({
      ...location,
      canvasId: 'canvas-1',
      name: 'Design',
      figBytes: new Uint8Array([1]),
      coverBytes: null
    })
    setOnline(true)
    const waiting = kickSyncEngine()
    try {
      await turns.requested
      // More kicks arrive while this window waits; it waits for one turn only.
      await kickSyncEngine()
      await kickSyncEngine()

      expect(installed.provider.writes).toEqual([])
      expect(turns.asked()).toBe(1)
    } finally {
      // The other window's turn ends, and this window's pump finishes before the test does.
      release()
      await waiting
    }
    await drain()
    expect(installed.provider.writes).toEqual([{ id: 'canvas-1', base: null }])
  })
})
