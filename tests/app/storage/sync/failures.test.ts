import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { StorageUnavailableError, type StorageLocation } from '@/app/integrations/storage'
import { S3HttpError } from '@/app/integrations/storage/s3/client'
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
 * which another window's rows and uploads it follows are; `databaseCloses` has the copies'
 * database close as the send fails, so the document's status can be neither written nor read.
 */
async function failingSave(error: Error, { databaseCloses = false } = {}) {
  await save('canvas-1', [1])
  let closed = false
  spyOn(installed.provider.adapter, 'putDocument').mockImplementationOnce(async () => {
    closed = databaseCloses
    throw error
  })
  const updateMeta = installed.store.updateMeta.bind(installed.store)
  spyOn(installed.store, 'updateMeta').mockImplementation(async (id, patch, options) => {
    if (closed) throw new Error('database closed')
    return updateMeta(id, patch, options)
  })
  const getMeta = installed.store.getMeta.bind(installed.store)
  spyOn(installed.store, 'getMeta').mockImplementation(async (id) => {
    if (closed) throw new Error('database closed')
    return getMeta(id)
  })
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

  test.each([
    ['failed for good', new Error('access denied')],
    ['waits for storage', new StorageUnavailableError('Sign in to sync')]
  ])('says it %s even when its status can be neither written nor read', async (_what, error) => {
    const events = await failingSave(error, { databaseCloses: true })

    expect(events).toContain('changed')
  })

  test('says it waits for storage to be reachable again, and keeps waiting', async () => {
    const events = await failingSave(new StorageUnavailableError('Sign in to sync'))

    expect(events).toContain('changed')
    const [job] = await getOutbox().list()
    expect(job && isParkedJob(job)).toBe(true)
  })

  test.each([
    ['a refusal by its status', new S3HttpError(403, 'Signature does not match'), true],
    ['a missing credential by its status', new S3HttpError(401, 'No key given'), true],
    [
      'a server failure whose message holds 403',
      new S3HttpError(503, 'Request 4031 failed'),
      false
    ],
    ['a failure without a status whose message holds 401', new Error('Read 1401 bytes'), false]
  ])('parks or retries %s', async (_what, error, parked) => {
    await failingSave(error)

    const [job] = await getOutbox().list()
    expect(job && isParkedJob(job)).toBe(parked)
  })
})
