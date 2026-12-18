import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { isEqual } from 'es-toolkit'

import type { StorageLocation } from '@/app/integrations/storage'
import type { LocalCanvasStore } from '@/app/storage/local-store'
import {
  getOutbox,
  keepBothVersions,
  kickSyncEngine,
  persistStorageCanvasLocally,
  readStorageConflict,
  replaceStoredVersion,
  resumeStorageSync,
  StorageConflictChangedError,
  syncUIState,
  takeStoredVersion,
  type OutboxJob
} from '@/app/storage/sync'
import { onStorageWorkspaceEvent } from '@/app/storage/workspace/events'

import {
  drainStorageSync as drain,
  installRevisionedStorage,
  offeredConflict,
  resetRevisionedStorage,
  type RevisionedProvider
} from '#tests/helpers/storage/revisions'
import { restoreOnline, setOnline } from '#tests/helpers/storage/windows'

const location: StorageLocation = {
  providerId: 'test-provider',
  profileId: 'server-a',
  containerId: 'workspace-1'
}

let store: LocalCanvasStore
let provider: RevisionedProvider

beforeEach(() => {
  ;({ store, provider } = installRevisionedStorage(location))
})

afterEach(() => {
  restoreOnline()
  resetRevisionedStorage()
})

async function save(canvasId: string, bytes: number[], name = 'Design', cover?: number[]) {
  await persistStorageCanvasLocally({
    ...location,
    canvasId,
    name,
    figBytes: new Uint8Array(bytes),
    coverBytes: cover ? new Uint8Array(cover) : null
  })
  await drain()
}

describe('storage revisions', () => {
  test('uploads each edit on top of the revision the previous upload created', async () => {
    await save('canvas-1', [1])
    await save('canvas-1', [1, 2])

    expect(provider.writes).toEqual([
      { id: 'canvas-1', base: null },
      { id: 'canvas-1', base: 'r1' }
    ])
    expect(await store.getMeta('canvas-1')).toMatchObject({
      syncStatus: 'synced',
      remoteRevision: 'r2',
      profileId: 'server-a',
      containerId: 'workspace-1'
    })
  })

  test('sends the cover a save drew with its file, and none once a save draws none', async () => {
    await save('canvas-1', [1], 'Design', [9, 9])
    await save('canvas-1', [1, 2])

    expect(provider.covers).toEqual([[9, 9], null])
  })

  test('keeps both versions and waits for a choice when someone else saved first', async () => {
    await save('canvas-1', [1])
    provider.saveElsewhere('canvas-1', new Uint8Array([9]))
    await save('canvas-1', [1, 2])
    await save('canvas-2', [5])

    expect(await store.getMeta('canvas-1')).toMatchObject({ remoteRevision: 'r1' })
    expect(await readStorageConflict('canvas-1')).toMatchObject({ conflictRevision: 'r2' })
    expect([...((await store.readFig('canvas-1')) ?? [])]).toEqual([1, 2])
    expect([...(provider.documents.get('canvas-1')?.bytes ?? [])]).toEqual([9])
    expect(await store.getMeta('canvas-2')).toMatchObject({ syncStatus: 'synced' })
    const parked = (await getOutbox().list()).filter((job) => job.canvasId === 'canvas-1')
    expect(parked.map((job) => job.nextAttemptAt)).toEqual([Number.MAX_SAFE_INTEGER])
  })

  test('uploads saves while the saves kept aside cannot be read', async () => {
    spyOn(store, 'listKeptSaves').mockRejectedValue(new Error('kept saves unavailable'))

    await save('canvas-1', [1])

    expect([...(provider.documents.get('canvas-1')?.bytes ?? [])]).toEqual([1])
    expect(await store.getMeta('canvas-1')).toMatchObject({ syncStatus: 'synced' })
  })

  test('says a save conflicts even when clearing its last error fails', async () => {
    await save('canvas-1', [1])
    provider.saveElsewhere('canvas-1', new Uint8Array([9]))
    const updateMeta = store.updateMeta.bind(store)
    let failed = false
    spyOn(store, 'updateMeta').mockImplementation(async (id, patch, options) => {
      if (!failed && isEqual(patch, { lastSyncError: null })) {
        failed = true
        throw new Error('database closed')
      }
      return updateMeta(id, patch, options)
    })
    setOnline(false)
    await persistStorageCanvasLocally({
      ...location,
      canvasId: 'canvas-1',
      name: 'Design',
      figBytes: new Uint8Array([1, 2]),
      coverBytes: null
    })
    // What the upload says from here on, the conflict among it.
    const events: string[] = []
    const stop = onStorageWorkspaceEvent((event) => {
      if (event.documentId === 'canvas-1') events.push(event.kind)
    })
    setOnline(true)
    await drain()
    stop()

    expect(failed).toBe(true)
    expect(await readStorageConflict('canvas-1')).toMatchObject({ conflictRevision: 'r2' })
    expect(events).toContain('changed')
  })

  test('waits for a file in Trash to be restored, then saves it on a retry', async () => {
    provider.trashed.add('canvas-1')
    await save('canvas-1', [1])
    // A later pump with nothing due leaves the failure showing.
    await kickSyncEngine()
    expect(syncUIState.value).toBe('error')
    await save('canvas-2', [5])

    expect(await store.getMeta('canvas-1')).toMatchObject({ syncStatus: 'trashed' })
    expect(await store.getMeta('canvas-2')).toMatchObject({ syncStatus: 'synced' })
    const parked = (await getOutbox().list()).filter((job) => job.canvasId === 'canvas-1')
    expect(parked.map((job) => job.nextAttemptAt)).toEqual([Number.MAX_SAFE_INTEGER])
    expect(provider.writes.filter((write) => write.id === 'canvas-1')).toHaveLength(1)
    // Another file's save does not leave the queue looking busy over the one in Trash.
    await kickSyncEngine()
    expect(syncUIState.value).toBe('error')

    provider.trashed.delete('canvas-1')
    await resumeStorageSync()
    await drain()
    expect(await store.getMeta('canvas-1')).toMatchObject({ syncStatus: 'synced' })
    expect([...(provider.documents.get('canvas-1')?.bytes ?? [])]).toEqual([1])
  })

  test('taking the stored version discards local edits and their pending upload', async () => {
    await save('canvas-1', [1])
    provider.saveElsewhere('canvas-1', new Uint8Array([9]))
    await save('canvas-1', [1, 2])

    await takeStoredVersion('canvas-1', await offeredConflict('canvas-1'))

    expect([...((await store.readFig('canvas-1')) ?? [])]).toEqual([9])
    expect(await store.getMeta('canvas-1')).toMatchObject({
      syncStatus: 'synced',
      remoteRevision: 'r2'
    })
    expect(await readStorageConflict('canvas-1')).toBeNull()
    expect(await getOutbox().list()).toEqual([])
  })

  test('keeping both saves local edits as a new document beside the stored version', async () => {
    await save('canvas-1', [1])
    provider.saveElsewhere('canvas-1', new Uint8Array([9]))
    await save('canvas-1', [1, 2])

    const { id: copyId } = await keepBothVersions(
      'canvas-1',
      'Design (your copy)',
      await offeredConflict('canvas-1')
    )
    await drain()

    expect(copyId).not.toBe('canvas-1')
    expect([...(provider.documents.get('canvas-1')?.bytes ?? [])]).toEqual([9])
    expect(provider.documents.get(copyId)).toMatchObject({ name: 'Design (your copy)' })
    expect([...(provider.documents.get(copyId)?.bytes ?? [])]).toEqual([1, 2])
    expect(await store.getMeta(copyId)).toMatchObject({ containerId: 'workspace-1' })
  })

  test('replacing uploads local edits over the newer stored version', async () => {
    await save('canvas-1', [1])
    provider.saveElsewhere('canvas-1', new Uint8Array([9]))
    await save('canvas-1', [1, 2])

    await replaceStoredVersion('canvas-1', await offeredConflict('canvas-1'))
    await drain()

    expect([...(provider.documents.get('canvas-1')?.bytes ?? [])]).toEqual([1, 2])
    expect(await store.getMeta('canvas-1')).toMatchObject({
      syncStatus: 'synced',
      remoteRevision: 'r3'
    })
    expect(await readStorageConflict('canvas-1')).toBeNull()
  })

  test('replacing looks up the newer revision when the conflict could not name it', async () => {
    provider.hideConflictRevisions()
    await save('canvas-1', [1])
    provider.saveElsewhere('canvas-1', new Uint8Array([9]))
    await save('canvas-1', [1, 2])
    expect(await readStorageConflict('canvas-1')).toMatchObject({ conflictRevision: null })

    await replaceStoredVersion('canvas-1', await offeredConflict('canvas-1'))
    await drain()

    expect([...(provider.documents.get('canvas-1')?.bytes ?? [])]).toEqual([1, 2])
    expect(await store.getMeta('canvas-1')).toMatchObject({ syncStatus: 'synced' })
  })

  /** The conflict of a save the provider could not name the newer revision for, as offered. */
  async function unnamedConflict() {
    provider.hideConflictRevisions()
    await save('canvas-1', [1])
    provider.saveElsewhere('canvas-1', new Uint8Array([9]))
    await save('canvas-1', [1, 2])
    return offeredConflict('canvas-1')
  }

  /** Runs `meanwhile` while replacing looks up the newer revision. */
  function duringLookup(meanwhile: () => Promise<unknown>) {
    const list = provider.adapter.listDocuments.bind(provider.adapter)
    spyOn(provider.adapter, 'listDocuments').mockImplementationOnce(async () => {
      await meanwhile()
      return list()
    })
  }

  test('replacing refuses once a newer save conflicted while it looked up the revision', async () => {
    const offered = await unnamedConflict()
    // A save made from the conflicting one replaces it, uploads, and conflicts in turn.
    duringLookup(() => save('canvas-1', [1, 2, 3]))

    await expect(replaceStoredVersion('canvas-1', offered)).rejects.toBeInstanceOf(
      StorageConflictChangedError
    )
    await drain()

    expect(await readStorageConflict('canvas-1')).not.toBeNull()
    expect(await getOutbox().list()).toHaveLength(1)
    expect([...(provider.documents.get('canvas-1')?.bytes ?? [])]).toEqual([9])
  })

  test('replacing refuses once another window resolved the conflict while it looked up', async () => {
    const offered = await unnamedConflict()
    // Another window takes the stored version for the same conflict.
    duringLookup(() => takeStoredVersion('canvas-1', offered))

    await expect(replaceStoredVersion('canvas-1', offered)).rejects.toBeInstanceOf(
      StorageConflictChangedError
    )
    await drain()

    expect(await store.getMeta('canvas-1')).toMatchObject({ syncStatus: 'synced' })
    expect(await getOutbox().list()).toHaveLength(0)
    expect([...(provider.documents.get('canvas-1')?.bytes ?? [])]).toEqual([9])
  })

  test('refuses to resolve a document that has no conflict', async () => {
    await save('canvas-1', [1])
    // The choice offered for the save the document holds, as if it had conflicted.
    await expect(
      takeStoredVersion('canvas-1', { revision: 1, conflictRevision: null })
    ).rejects.toBeInstanceOf(StorageConflictChangedError)
  })
})

describe('replacing with a save while another window resolves the same conflict', () => {
  /** A save that conflicted with a revision stored elsewhere, and the choice offered for it. */
  async function namedConflict() {
    await save('canvas-1', [1])
    provider.saveElsewhere('canvas-1', new Uint8Array([9]))
    await save('canvas-1', [1, 2])
    return offeredConflict('canvas-1')
  }

  /** Runs `meanwhile` as replacing writes the document's state. */
  function duringStateWrite(meanwhile: () => Promise<unknown>) {
    const updateMeta = store.updateMeta.bind(store)
    spyOn(store, 'updateMeta').mockImplementationOnce(async (...args) => {
      await meanwhile()
      return updateMeta(...args)
    })
  }

  test('keeping both leaves the upload a replace finished after the download, refusing', async () => {
    const offered = await namedConflict()
    // The stored version is downloaded, then another window replaces with the save, which uploads.
    const removeUnlessChanged = getOutbox().removeUnlessChanged.bind(getOutbox())
    spyOn(getOutbox(), 'removeUnlessChanged').mockImplementationOnce(async (...args) => {
      await replaceStoredVersion('canvas-1', offered)
      await drain()
      return removeUnlessChanged(...args)
    })

    await expect(keepBothVersions('canvas-1', 'Design (copy)', offered)).rejects.toBeInstanceOf(
      StorageConflictChangedError
    )

    expect([...(provider.documents.get('canvas-1')?.bytes ?? [])]).toEqual([1, 2])
    expect([...((await store.readFig('canvas-1')) ?? [])]).toEqual([1, 2])
    // Synced as the save it uploaded, not as the stored version downloaded before.
    expect(await store.getMeta('canvas-1')).toMatchObject({
      syncStatus: 'synced',
      syncedRevision: 2,
      syncedRemoteRevision: 'r4'
    })
  })

  test('leaves the stored version another window took, refusing', async () => {
    const offered = await namedConflict()
    duringStateWrite(() => takeStoredVersion('canvas-1', offered))

    await expect(replaceStoredVersion('canvas-1', offered)).rejects.toBeInstanceOf(
      StorageConflictChangedError
    )

    expect(await store.getMeta('canvas-1')).toMatchObject({ syncStatus: 'synced' })
    expect(await getOutbox().list()).toEqual([])
  })

  test('leaves the copy a replace that finished meanwhile synced, refusing', async () => {
    const offered = await namedConflict()
    // Another window replaces with the save, and it uploads.
    duringStateWrite(async () => {
      await replaceStoredVersion('canvas-1', offered)
      await drain()
    })

    await expect(replaceStoredVersion('canvas-1', offered)).rejects.toBeInstanceOf(
      StorageConflictChangedError
    )

    expect(await store.getMeta('canvas-1')).toMatchObject({
      syncStatus: 'synced',
      remoteRevision: 'r3'
    })
    expect(await getOutbox().list()).toEqual([])
  })

  test('leaves a newer conflict the same save met since, refusing', async () => {
    const offered = await namedConflict()
    // Another window replaces with the save, and it conflicts again with a newer revision.
    duringStateWrite(async () => {
      await replaceStoredVersion('canvas-1', offered)
      provider.saveElsewhere('canvas-1', new Uint8Array([8]))
      await drain()
    })

    await expect(replaceStoredVersion('canvas-1', offered)).rejects.toBeInstanceOf(
      StorageConflictChangedError
    )
    await drain()

    expect(await readStorageConflict('canvas-1')).toMatchObject({ conflictRevision: 'r3' })
    // The other window's replace met the newer revision; this one sent nothing more.
    expect(provider.writes.map((write) => write.base)).toEqual([null, 'r1', 'r2'])
  })
})

describe('retrying saves', () => {
  test('keeps the save a replace rebased since the retry read the queue', async () => {
    await save('canvas-1', [1])
    provider.saveElsewhere('canvas-1', new Uint8Array([9]))
    await save('canvas-1', [1, 2])
    const offered = await offeredConflict('canvas-1')
    // Retry reads the queue, then the save is replaced before Retry reschedules it, as another
    // window does while this one's engine is offline.
    setOnline(false)
    const list = getOutbox().list.bind(getOutbox())
    spyOn(getOutbox(), 'list').mockImplementationOnce(async () => {
      const jobs = await list()
      await replaceStoredVersion('canvas-1', offered)
      return jobs
    })

    await resumeStorageSync()
    setOnline(true)
    await drain()

    expect(await readStorageConflict('canvas-1')).toBeNull()
    expect(provider.writes.map((write) => write.base)).toEqual([null, 'r1', 'r2'])
    expect([...(provider.documents.get('canvas-1')?.bytes ?? [])]).toEqual([1, 2])
  })

  test('keeps the save a replace rebased while the retried upload was failing', async () => {
    await save('canvas-1', [1])
    provider.saveElsewhere('canvas-1', new Uint8Array([9]))
    await save('canvas-1', [1, 2])
    const offered = await offeredConflict('canvas-1')
    // The retried upload builds on the old revision; another window replaces while it is sent.
    const putDocument = provider.adapter.putDocument.bind(provider.adapter)
    spyOn(provider.adapter, 'putDocument').mockImplementationOnce(async (...args) => {
      setOnline(false)
      await replaceStoredVersion('canvas-1', offered)
      setOnline(true)
      return putDocument(...args)
    })

    await resumeStorageSync()
    await drain()

    expect(await readStorageConflict('canvas-1')).toBeNull()
    expect(provider.writes.map((write) => write.base)).toEqual([null, 'r1', 'r1', 'r2'])
    expect([...(provider.documents.get('canvas-1')?.bytes ?? [])]).toEqual([1, 2])
  })

  test('finishes a save whose upload landed without sending it again', async () => {
    await save('canvas-1', [1])
    // The upload lands, then setting aside what it no longer needs fails once.
    spyOn(store, 'dropKeptSaves').mockRejectedValueOnce(new Error('disk full'))
    await persistStorageCanvasLocally({
      ...location,
      canvasId: 'canvas-1',
      name: 'Design',
      figBytes: new Uint8Array([1, 2]),
      coverBytes: null
    })
    await drain()
    expect(await getOutbox().list()).toHaveLength(1)

    await resumeStorageSync()
    await drain()

    expect(provider.writes.map((write) => write.base)).toEqual([null, 'r1'])
    expect(await readStorageConflict('canvas-1')).toBeNull()
    expect(await getOutbox().list()).toEqual([])
    expect(await store.getMeta('canvas-1')).toMatchObject({
      syncStatus: 'synced',
      remoteRevision: 'r2'
    })
  })

  test('finishes a save uploaded to a provider without revisions without sending it again', async () => {
    // The provider stores files as they are sent and names no revision, as S3 does.
    const putDocument = provider.adapter.putDocument.bind(provider.adapter)
    spyOn(provider.adapter, 'putDocument').mockImplementation(async (...args) => {
      await putDocument(...args)
      return { revision: null }
    })
    spyOn(store, 'dropKeptSaves').mockRejectedValueOnce(new Error('disk full'))
    await save('canvas-1', [1])
    expect(await getOutbox().list()).toHaveLength(1)

    await resumeStorageSync()
    await drain()

    expect(provider.writes).toHaveLength(1)
    expect(await getOutbox().list()).toEqual([])
    expect(await store.getMeta('canvas-1')).toMatchObject({ syncStatus: 'synced' })
  })
})

describe('a failed upload of a save another window uploaded meanwhile', () => {
  test('leaves the copy as that upload did', async () => {
    await save('canvas-1', [1])
    const putDocument = provider.adapter.putDocument.bind(provider.adapter)
    // Another window uploads the save and finishes it while this window's request fails.
    spyOn(provider.adapter, 'putDocument').mockImplementationOnce(async (...args) => {
      const [job] = await getOutbox().list()
      if (!job) throw new Error('Expected the save to be queued')
      const written = await putDocument(...args)
      await store.updateMeta('canvas-1', {
        syncedRevision: job.revision,
        syncedRemoteRevision: written.revision,
        remoteRevision: written.revision,
        syncStatus: 'synced'
      })
      await getOutbox().remove(job.id)
      throw new Error('network down')
    })

    await save('canvas-1', [1, 2])

    expect(await getOutbox().list()).toEqual([])
    expect(await store.getMeta('canvas-1')).toMatchObject({
      syncStatus: 'synced',
      lastSyncError: null,
      remoteRevision: 'r2'
    })
  })

  /** Another window uploads the copy's save `revision` and finishes it, removing its job. */
  async function uploadedElsewhere(revision: number, jobId: string) {
    const bytes = await store.readFig('canvas-1')
    if (!bytes) throw new Error('Expected the copy')
    const base = provider.documents.get('canvas-1')?.revision ?? null
    const written = await putDocument(
      'canvas-1',
      bytes,
      { name: 'Design', updatedAt: '' },
      () => undefined,
      {
        baseRevision: base
      }
    )
    await store.updateMeta('canvas-1', {
      syncedRevision: revision,
      syncedRemoteRevision: written.revision,
      remoteRevision: written.revision,
      syncStatus: 'synced',
      lastSyncError: null
    })
    await getOutbox().remove(jobId)
  }

  let putDocument: RevisionedProvider['adapter']['putDocument']

  /** This window's next upload fails, and `meanwhile` runs once it has rescheduled the save. */
  function failingWhile(meanwhile: (job: OutboxJob) => Promise<void>) {
    putDocument = provider.adapter.putDocument.bind(provider.adapter)
    spyOn(provider.adapter, 'putDocument').mockRejectedValueOnce(new Error('network down'))
    const update = getOutbox().update.bind(getOutbox())
    spyOn(getOutbox(), 'update').mockImplementationOnce(async (job, matches) => {
      const recorded = await update(job, matches)
      await meanwhile(job)
      return recorded
    })
  }

  test('leaves the copy synced when that upload finishes after the failure is recorded', async () => {
    await save('canvas-1', [1])
    failingWhile((job) => uploadedElsewhere(job.revision, job.id))

    await save('canvas-1', [1, 2])

    expect(await getOutbox().list()).toEqual([])
    expect(await store.getMeta('canvas-1')).toMatchObject({
      syncStatus: 'synced',
      lastSyncError: null
    })
  })

  test('leaves the copy synced when a later save uploads too after the failure is recorded', async () => {
    await save('canvas-1', [1])
    failingWhile(async (job) => {
      await uploadedElsewhere(job.revision, job.id)
      // A save made from it then uploads as well.
      setOnline(false)
      const later = await persistStorageCanvasLocally({
        ...location,
        canvasId: 'canvas-1',
        name: 'Design',
        figBytes: new Uint8Array([1, 2, 3]),
        coverBytes: null,
        base: { localRevision: job.revision, remoteRevision: null }
      })
      const [queued] = await getOutbox().list()
      if (!queued) throw new Error('Expected the later save to be queued')
      await uploadedElsewhere(later.revision, queued.id)
      setOnline(true)
    })

    await save('canvas-1', [1, 2])

    expect(await getOutbox().list()).toEqual([])
    expect(await store.getMeta('canvas-1')).toMatchObject({
      revision: 3,
      syncStatus: 'synced',
      lastSyncError: null
    })
  })
})
