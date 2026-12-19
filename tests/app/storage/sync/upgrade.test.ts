import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { createDeferred } from '@open-pencil/std/async'
import { expectDefined } from '@open-pencil/test-support/assert'
import { asDouble } from '@open-pencil/test-support/doubles'

import type { StorageLocation } from '@/app/integrations/storage'
import type { LocalCanvasMeta, LocalCanvasStore } from '@/app/storage/local-store'
import {
  createMemoryOutbox,
  getOutbox,
  keepBothVersions,
  persistStorageCanvasLocally,
  readStorageConflict,
  replaceStoredVersion,
  resetOutboxForTests,
  takeStoredVersion
} from '@/app/storage/sync'
import { adoptPreviousConflicts } from '@/app/storage/sync/upgrade'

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

async function save(canvasId: string, bytes: number[]) {
  await persistStorageCanvasLocally({
    ...location,
    canvasId,
    name: 'Design',
    figBytes: new Uint8Array(bytes)
  })
  await drain()
}

/**
 * Document `canvasId` as the previous release left a conflict: its save parked without saying why,
 * and the copy's record saying it conflicted, with the revision it conflicted with or none.
 */
async function previousReleaseConflict(canvasId: string, conflictRevision: string | null) {
  await save(canvasId, [1])
  provider.saveElsewhere(canvasId, new Uint8Array([9]))
  await save(canvasId, [1, 2])
  const outbox = getOutbox()
  for (const job of await outbox.list()) {
    if (job.canvasId === canvasId) await outbox.update({ ...job, conflict: undefined })
  }
  // The previous release's record, whose fields this release no longer has.
  await store.updateMeta(
    canvasId,
    asDouble<Partial<LocalCanvasMeta>>({ syncStatus: 'conflict', conflictRevision })
  )
  expect(await readStorageConflict(canvasId)).toBeNull()
}

/** The app starts again on the queue and copies it left, and sync starts with it. */
async function restartSync() {
  const jobs = await getOutbox().list()
  const outbox = createMemoryOutbox()
  resetOutboxForTests(outbox)
  for (const job of jobs) await outbox.enqueue(job)
  await drain()
}

/** What the queue and the copies' records hold, to compare before and after. */
async function snapshot() {
  return { jobs: await getOutbox().list(), metas: await store.listMetas() }
}

describe('conflicts the previous release recorded', () => {
  test('are offered once sync starts, with the revision each conflicted with', async () => {
    await previousReleaseConflict('named', 'r2')
    await previousReleaseConflict('unnamed', null)

    await restartSync()

    expect(await readStorageConflict('named')).toMatchObject({ conflictRevision: 'r2' })
    expect(await readStorageConflict('unnamed')).toMatchObject({ conflictRevision: null })
    for (const id of ['named', 'unnamed']) {
      const meta = await store.getMeta(id)
      expect(meta?.syncStatus).toBe('pending')
      expect(meta && 'conflictRevision' in meta ? meta.conflictRevision : undefined).toBeUndefined()
    }
  })

  test('are resolved by each choice', async () => {
    await previousReleaseConflict('taken', 'r2')
    await previousReleaseConflict('kept', 'r4')
    await previousReleaseConflict('replaced', null)
    await restartSync()

    await takeStoredVersion('taken', await offeredConflict('taken'))
    const { id: copyId } = await keepBothVersions(
      'kept',
      'Design (copy)',
      await offeredConflict('kept')
    )
    await replaceStoredVersion('replaced', await offeredConflict('replaced'))
    await drain()

    expect([...(provider.documents.get('taken')?.bytes ?? [])]).toEqual([9])
    expect([...(provider.documents.get('kept')?.bytes ?? [])]).toEqual([9])
    expect([...(provider.documents.get(copyId)?.bytes ?? [])]).toEqual([1, 2])
    expect([...(provider.documents.get('replaced')?.bytes ?? [])]).toEqual([1, 2])
    for (const id of ['taken', 'kept', 'replaced']) {
      expect(await readStorageConflict(id)).toBeNull()
      expect(await store.getMeta(id)).toMatchObject({ syncStatus: 'synced' })
    }
  })

  test('of a copy whose save is no longer queued are offered for the copy', async () => {
    await previousReleaseConflict('copy', 'r2')
    const outbox = getOutbox()
    for (const job of await outbox.list()) await outbox.remove(job.id)

    await restartSync()

    const { revision } = expectDefined(await store.getMeta('copy'))
    expect(await readStorageConflict('copy')).toEqual({ revision, conflictRevision: 'r2' })
    await replaceStoredVersion('copy', await offeredConflict('copy'))
    await drain()
    expect([...(provider.documents.get('copy')?.bytes ?? [])]).toEqual([1, 2])
  })

  test('are moved only once, however often sync starts', async () => {
    await previousReleaseConflict('named', 'r2')
    await previousReleaseConflict('unnamed', null)
    await restartSync()
    const once = await snapshot()

    await adoptPreviousConflicts(store, getOutbox())
    await Promise.all([
      adoptPreviousConflicts(store, getOutbox()),
      adoptPreviousConflicts(store, getOutbox())
    ])

    expect(await snapshot()).toEqual(once)
  })
})

describe('moving the previous release’s conflicts when it fails', () => {
  test('moves them on the next start of sync, as it is retried', async () => {
    await previousReleaseConflict('named', 'r2')
    spyOn(store, 'listMetas').mockRejectedValueOnce(new Error('The store is busy'))

    await restartSync()
    expect(await readStorageConflict('named')).toBeNull()
    await drain()

    expect(await readStorageConflict('named')).toMatchObject({ conflictRevision: 'r2' })
  })

  test('moves the rest once it failed partway, and the ones moved stay as they are', async () => {
    await previousReleaseConflict('first', 'r2')
    await previousReleaseConflict('second', 'r4')
    const updateMeta = store.updateMeta.bind(store)
    let writes = 0
    // The second record written cannot be, the first time.
    spyOn(store, 'updateMeta').mockImplementation(async (...args) => {
      writes++
      if (writes === 2) throw new Error('The store is busy')
      return updateMeta(...args)
    })

    await restartSync()
    await drain()

    expect(await readStorageConflict('first')).toMatchObject({ conflictRevision: 'r2' })
    expect(await readStorageConflict('second')).toMatchObject({ conflictRevision: 'r4' })
    for (const id of ['first', 'second']) {
      expect((await store.getMeta(id))?.syncStatus).toBe('pending')
    }
    expect((await getOutbox().list()).map((job) => job.canvasId).toSorted()).toEqual([
      'first',
      'second'
    ])
  })
})

describe('two windows moving the previous release’s conflicts at once', () => {
  /** A lock the test hands to one waiter at a time, as the browser hands a Web Lock. */
  function lockInTurns() {
    const waiting: (() => void)[] = []
    return {
      lock: (run: () => Promise<void>) =>
        new Promise<void>((resolve, reject) => {
          waiting.push(() => void run().then(resolve, reject))
        }),
      grant: () => waiting.shift()?.()
    }
  }

  test('the later one leaves a conflict the person resolved after the first moved it', async () => {
    await previousReleaseConflict('doc', 'r2')
    // The second window reads the records only once the first has moved them, and the person
    // has taken the stored version since.
    const secondRead = createDeferred<undefined>()
    const secondWindowStore: LocalCanvasStore = {
      ...store,
      listMetas: async (...args) => {
        const metas = await store.listMetas(...args)
        await secondRead.promise
        return metas
      }
    }
    const { lock, grant } = lockInTurns()
    const first = adoptPreviousConflicts(store, getOutbox(), lock)
    const second = adoptPreviousConflicts(secondWindowStore, getOutbox(), lock)

    grant()
    await first
    await takeStoredVersion('doc', await offeredConflict('doc'))
    grant()
    secondRead.resolve(undefined)
    await second

    expect(await readStorageConflict('doc')).toBeNull()
    expect(await getOutbox().list()).toEqual([])
    expect(await store.getMeta('doc')).toMatchObject({ syncStatus: 'synced' })
  })
})

describe('a save the previous release queued, without the revision it builds on', () => {
  test('conflicts with a revision stored since, though a later save moved the copy on', async () => {
    await save('doc', [1])
    // The previous release queued a save offline, saying only its local revision.
    setOnline(false)
    await persistStorageCanvasLocally({
      ...location,
      canvasId: 'doc',
      name: 'Design',
      figBytes: new Uint8Array([1, 2])
    })
    const outbox = getOutbox()
    const [queued] = await outbox.list()
    if (!queued) throw new Error('Expected the save to be queued')
    await outbox.remove(queued.id)
    await outbox.enqueue({ canvasId: 'doc', type: 'putCanvas', revision: queued.revision })
    // The app starts on it, still offline, and someone else stores a newer revision meanwhile.
    const restarted = createMemoryOutbox()
    resetOutboxForTests(restarted)
    for (const job of await outbox.list()) await restarted.enqueue(job)
    // What sync does first as it starts.
    await adoptPreviousConflicts(store, restarted)
    provider.saveElsewhere('doc', new Uint8Array([9]))
    // A window that opened that newer revision saves, setting the previous release's save aside.
    await persistStorageCanvasLocally({
      ...location,
      canvasId: 'doc',
      name: 'Design',
      figBytes: new Uint8Array([9, 1]),
      base: { localRevision: null, remoteRevision: 'r2' }
    })
    setOnline(true)
    await drain()

    expect(provider.writes.at(1)).toEqual({ id: 'doc', base: 'r1' })
    expect(await readStorageConflict('doc')).not.toBeNull()
  })
})
