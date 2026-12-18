import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { StorageUnavailableError, type StorageLocation } from '@/app/integrations/storage'
import { getOutbox, persistStorageCanvasLocally } from '@/app/storage/sync'
import { isParkedJob } from '@/app/storage/sync/types'
import { onStorageWorkspaceEvent } from '@/app/storage/workspace/events'

import { drainStorageSync as drain, useRevisionedStorage } from '#tests/helpers/storage/revisions'
import { restoreOnline, setOnline } from '#tests/helpers/storage/windows'

const location: StorageLocation = {
  providerId: 'test-provider',
  profileId: 'server-a',
  containerId: 'workspace-1'
}

const { installed, save } = useRevisionedStorage(location)

afterEach(restoreOnline)

/**
 * A save of the document that fails to send with `error`, as heard by a listener of its events,
 * which another window's rows and uploads it follows are; `statusFails` makes the document's
 * status write fail too, as a closed database does.
 */
async function failingSave(error: Error, { statusFails = false } = {}) {
  await save('canvas-1', [1])
  spyOn(installed.provider.adapter, 'putDocument').mockRejectedValueOnce(error)
  if (statusFails) {
    const updateMeta = installed.store.updateMeta.bind(installed.store)
    spyOn(installed.store, 'updateMeta').mockImplementation(async (id, patch, options) => {
      if ('syncStatus' in patch && patch.syncStatus !== 'synced') throw new Error('database closed')
      return updateMeta(id, patch, options)
    })
  }
  setOnline(false)
  await persistStorageCanvasLocally({
    ...location,
    canvasId: 'canvas-1',
    name: 'Design',
    figBytes: new Uint8Array([1, 2]),
    coverBytes: null
  })
  const events: string[] = []
  const stop = onStorageWorkspaceEvent((event) => {
    if (event.documentId === 'canvas-1') events.push(event.kind)
  })
  setOnline(true)
  await drain()
  stop()
  return events
}

describe('a save that fails to send', () => {
  test.each([
    ['for good', 'access denied'],
    ['for now', 'network down']
  ])('says it failed %s', async (_how, message) => {
    const events = await failingSave(new Error(message))

    expect(await installed.store.getMeta('canvas-1')).toMatchObject({ lastSyncError: message })
    expect(events).toContain('changed')
  })

  test('says it failed for good even when its status cannot be written', async () => {
    const events = await failingSave(new Error('access denied'), { statusFails: true })

    expect(events).toContain('changed')
  })

  test('says it waits for storage to be reachable again, and keeps waiting', async () => {
    const events = await failingSave(new StorageUnavailableError('Sign in to sync'))

    expect(events).toContain('changed')
    const [job] = await getOutbox().list()
    expect(job && isParkedJob(job)).toBe(true)
  })
})
