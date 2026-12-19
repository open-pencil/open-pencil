import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import type { StorageLocation } from '@/app/integrations/storage'
import {
  getOutbox,
  keepBothVersions,
  persistStorageCanvasLocally,
  readStorageConflict,
  replaceStoredVersion,
  StorageConflictChangedError,
  takeStoredVersion,
  type StorageConflict
} from '@/app/storage/sync'
import { enqueuePutCanvas, type PutCanvasInput } from '@/app/storage/sync/engine'
import * as queued from '@/app/storage/sync/queued'

import {
  drainStorageSync as drain,
  duringNextStateWrite,
  offeredConflict,
  useRevisionedStorage
} from '#tests/helpers/storage/revisions'
import { restoreOnline, setOnline } from '#tests/helpers/storage/windows'

const location: StorageLocation = {
  providerId: 'test-provider',
  profileId: 'server-a',
  containerId: 'workspace-1'
}

const { installed, save } = useRevisionedStorage(location)

afterEach(restoreOnline)

/** A save that conflicted with a revision stored elsewhere, and the choice offered for it. */
async function namedConflict() {
  await save('canvas-1', [1])
  installed.provider.saveElsewhere('canvas-1', new Uint8Array([9]))
  await save('canvas-1', [1, 2])
  return offeredConflict('canvas-1')
}

describe('replacing with a save while another window resolves the same conflict', () => {
  test('keeping both leaves the upload a replace finished after the download, refusing', async () => {
    const offered = await namedConflict()
    // The stored version is downloaded, then another window replaces with the save, which uploads.
    const removeUnlessChanged = getOutbox().removeUnlessChanged.bind(getOutbox())
    spyOn(getOutbox(), 'removeUnlessChanged').mockImplementationOnce(async (...args) => {
      await replaceStoredVersion('canvas-1', offered)
      await drain()
      return removeUnlessChanged(...args)
    })

    const refused = await keepBothVersions('canvas-1', 'Design (copy)', offered).then(
      () => null,
      (error: unknown) => error
    )

    expect(refused).toBeInstanceOf(StorageConflictChangedError)
    // The copy was made before the original refused, and the refusal says which it is.
    const copy = (await installed.store.listMetas()).find((meta) => meta.id !== 'canvas-1')
    expect(copy?.name).toBe('Design (copy)')
    expect(refused).toMatchObject({ keptCopy: { id: copy?.id, name: 'Design (copy)' } })
    expect([...(installed.provider.documents.get('canvas-1')?.bytes ?? [])]).toEqual([1, 2])
    expect([...((await installed.store.readFig('canvas-1')) ?? [])]).toEqual([1, 2])
    // Synced as the save it uploaded, not as the stored version downloaded before.
    expect(await installed.store.getMeta('canvas-1')).toMatchObject({
      syncStatus: 'synced',
      syncedRevision: 2,
      syncedRemoteRevision: 'r4'
    })
  })

  test('taking the stored version leaves a later save that uploaded meanwhile, refusing', async () => {
    const offered = await namedConflict()
    // The stored version is downloaded; meanwhile another window replaces with the save, and a
    // save made from it uploads too.
    const getDocument = installed.provider.adapter.getDocument.bind(installed.provider.adapter)
    spyOn(installed.provider.adapter, 'getDocument').mockImplementationOnce(async (...args) => {
      const downloaded = await getDocument(...args)
      await replaceStoredVersion('canvas-1', offered)
      await drain()
      await save('canvas-1', [1, 2, 3])
      return downloaded
    })

    await expect(takeStoredVersion('canvas-1', offered)).rejects.toBeInstanceOf(
      StorageConflictChangedError
    )

    expect([...((await installed.store.readFig('canvas-1')) ?? [])]).toEqual([1, 2, 3])
    expect(await installed.store.getMeta('canvas-1')).toMatchObject({
      syncStatus: 'synced',
      syncedRemoteRevision: 'r4'
    })
  })

  test('leaves the stored version another window took, refusing', async () => {
    const offered = await namedConflict()
    duringNextStateWrite(installed.store, () => takeStoredVersion('canvas-1', offered))

    await expect(replaceStoredVersion('canvas-1', offered)).rejects.toBeInstanceOf(
      StorageConflictChangedError
    )

    expect(await installed.store.getMeta('canvas-1')).toMatchObject({ syncStatus: 'synced' })
    expect(await getOutbox().list()).toEqual([])
  })

  test('leaves the copy a replace that finished meanwhile synced, refusing', async () => {
    const offered = await namedConflict()
    // Another window replaces with the save, and it uploads.
    duringNextStateWrite(installed.store, async () => {
      await replaceStoredVersion('canvas-1', offered)
      await drain()
    })

    await expect(replaceStoredVersion('canvas-1', offered)).rejects.toBeInstanceOf(
      StorageConflictChangedError
    )

    expect(await installed.store.getMeta('canvas-1')).toMatchObject({
      syncStatus: 'synced',
      remoteRevision: 'r3'
    })
    expect(await getOutbox().list()).toEqual([])
  })

  test('leaves a newer conflict the same save met since, refusing', async () => {
    const offered = await namedConflict()
    // Another window replaces with the save, and it conflicts again with a newer revision.
    duringNextStateWrite(installed.store, async () => {
      await replaceStoredVersion('canvas-1', offered)
      installed.provider.saveElsewhere('canvas-1', new Uint8Array([8]))
      await drain()
    })

    await expect(replaceStoredVersion('canvas-1', offered)).rejects.toBeInstanceOf(
      StorageConflictChangedError
    )
    await drain()

    expect(await readStorageConflict('canvas-1')).toMatchObject({ conflictRevision: 'r3' })
    // The other window's replace met the newer revision; this one sent nothing more.
    expect(installed.provider.writes.map((write) => write.base)).toEqual([null, 'r1', 'r2'])
  })
})

describe('taking the stored version while a save made from the conflicting one is queued', () => {
  /**
   * The tab of the conflicting save saves again, from it; `beforeQueued` runs once its bytes are
   * in the copy and before it is queued, as another window's choice can.
   */
  async function saveFromConflict(offered: StorageConflict, beforeQueued: () => Promise<void>) {
    return persistStorageCanvasLocally(
      {
        ...location,
        canvasId: 'canvas-1',
        name: 'Design',
        figBytes: new Uint8Array([1, 2, 3]),
        coverBytes: null,
        base: { localRevision: offered.revision, remoteRevision: 'r1' }
      },
      {
        store: installed.store,
        enqueueCanvas: async (input: PutCanvasInput) => {
          await beforeQueued()
          return enqueuePutCanvas(input)
        }
      }
    )
  }

  /** The descendant's save conflicts on its own, built on what the conflicting save built on. */
  async function expectConflictsOnItsOwn(revision: number) {
    await drain()
    expect([...((await installed.store.readFig('canvas-1')) ?? [])]).toEqual([1, 2, 3])
    expect([...(installed.provider.documents.get('canvas-1')?.bytes ?? [])]).toEqual([9])
    // Nothing uploads on a base the conflict was not settled to.
    expect(installed.provider.writes.map((write) => write.base)).toEqual([null, 'r1', 'r1'])
    expect(await readStorageConflict('canvas-1')).toEqual({ revision, conflictRevision: 'r2' })
  }

  test('refuses Use Cloud in another window before the save is queued', async () => {
    const offered = await namedConflict()
    setOnline(false)
    const refused: unknown[] = []

    const saved = await saveFromConflict(offered, () =>
      takeStoredVersion('canvas-1', offered).then(
        () => undefined,
        (error: unknown) => void refused.push(error)
      )
    )
    setOnline(true)

    expect(refused).toHaveLength(1)
    expect(refused[0]).toBeInstanceOf(StorageConflictChangedError)
    await expectConflictsOnItsOwn(saved.revision)
  })

  test('refuses Keep both in another window before the save is queued', async () => {
    const offered = await namedConflict()
    setOnline(false)
    const refused: unknown[] = []

    const saved = await saveFromConflict(offered, () =>
      keepBothVersions('canvas-1', 'Design (copy)', offered).then(
        () => undefined,
        (error: unknown) => void refused.push(error)
      )
    )
    setOnline(true)

    expect(refused[0]).toBeInstanceOf(StorageConflictChangedError)
    await expectConflictsOnItsOwn(saved.revision)
  })

  test('refuses Use Cloud once the save is queued in the conflicting one’s place', async () => {
    const offered = await namedConflict()
    setOnline(false)
    const saved = await saveFromConflict(offered, async () => undefined)

    await expect(takeStoredVersion('canvas-1', offered)).rejects.toBeInstanceOf(
      StorageConflictChangedError
    )
    setOnline(true)

    await expectConflictsOnItsOwn(saved.revision)
  })

  test('leaves nothing on the base of a replace refused meanwhile', async () => {
    const offered = await namedConflict()
    // As a replace has written the copy's base and waits to rebase the conflicting save, a save
    // is made from it and Use Cloud is chosen in another window before that save is queued.
    const update = getOutbox().update.bind(getOutbox())
    spyOn(getOutbox(), 'update').mockImplementationOnce(async (job, matches) => {
      setOnline(false)
      await saveFromConflict(offered, () =>
        takeStoredVersion('canvas-1', offered).then(
          () => undefined,
          () => undefined
        )
      )
      setOnline(true)
      return update(job, matches)
    })

    await expect(replaceStoredVersion('canvas-1', offered)).rejects.toBeInstanceOf(
      StorageConflictChangedError
    )
    await drain()

    expect([...(installed.provider.documents.get('canvas-1')?.bytes ?? [])]).toEqual([9])
    expect(installed.provider.writes.map((write) => write.base)).not.toContain('r2')
    expect(await readStorageConflict('canvas-1')).not.toBeNull()
    expect([...((await installed.store.readFig('canvas-1')) ?? [])]).toEqual([1, 2, 3])
  })
})

describe('an upload whose answer arrives after another window replaced with it', () => {
  test('leaves the copy as that replace left it, and the next save builds on it', async () => {
    await save('canvas-1', [1])
    setOnline(false)
    await persistStorageCanvasLocally({
      ...location,
      canvasId: 'canvas-1',
      name: 'Design',
      figBytes: new Uint8Array([1, 2]),
      coverBytes: null
    })
    // This window's upload is stored, but its answer waits. Meanwhile another window sends the
    // same save, which conflicts with that upload, and replaces with it.
    const putDocument = installed.provider.adapter.putDocument.bind(installed.provider.adapter)
    spyOn(installed.provider.adapter, 'putDocument').mockImplementationOnce(async (...args) => {
      const written = await putDocument(...args)
      const [job] = await getOutbox().list()
      if (!job) throw new Error('Expected the save to be queued')
      await getOutbox().update({
        ...job,
        nextAttemptAt: Number.MAX_SAFE_INTEGER,
        conflict: { remoteRevision: written.revision }
      })
      const offered = await offeredConflict('canvas-1')
      await replaceStoredVersion('canvas-1', offered)
      const bytes = await installed.store.readFig('canvas-1')
      if (!bytes) throw new Error('Expected the copy')
      const replaced = await putDocument('canvas-1', bytes, args[2], () => undefined, {
        baseRevision: written.revision
      })
      await installed.store.updateMeta('canvas-1', {
        syncedRevision: job.revision,
        syncedRemoteRevision: replaced.revision,
        remoteRevision: replaced.revision,
        syncStatus: 'synced'
      })
      await getOutbox().remove(job.id)
      return written
    })
    setOnline(true)
    await drain()

    await save('canvas-1', [1, 2, 3])

    expect(await readStorageConflict('canvas-1')).toBeNull()
    expect(installed.provider.writes.map((write) => write.base)).toEqual([null, 'r1', 'r2', 'r3'])
  })
})

describe('taking the stored version while a later save of the copy uploads', () => {
  test.each([
    ['Use Cloud', (offered: StorageConflict) => takeStoredVersion('canvas-1', offered)],
    [
      'Keep both',
      (offered: StorageConflict) => keepBothVersions('canvas-1', 'Design (copy)', offered)
    ]
  ])('%s leaves it, refusing', async (_choice, choose) => {
    const offered = await namedConflict()
    const [conflicting] = await getOutbox().list()
    let checked = false
    // The stored version is downloaded; meanwhile another window replaces with the conflicting
    // save, and a save made on what that stored is queued, then uploads once the choice has
    // checked the copy and before it writes the stored version.
    const getDocument = installed.provider.adapter.getDocument.bind(installed.provider.adapter)
    spyOn(installed.provider.adapter, 'getDocument').mockImplementationOnce(async (...args) => {
      const downloaded = await getDocument(...args)
      await replaceStoredVersion('canvas-1', offered)
      await drain()
      setOnline(false)
      await persistStorageCanvasLocally({
        ...location,
        canvasId: 'canvas-1',
        name: 'Design',
        figBytes: new Uint8Array([1, 2, 3]),
        coverBytes: null
      })
      checked = true
      return downloaded
    })
    const removeUnlessChanged = getOutbox().removeUnlessChanged.bind(getOutbox())
    spyOn(getOutbox(), 'removeUnlessChanged').mockImplementation(async (id, matches) => {
      // Only the choice's own step: the engine removes its jobs the same way.
      if (checked && id === conflicting?.id) {
        checked = false
        setOnline(true)
        await drain()
      }
      return removeUnlessChanged(id, matches)
    })

    await expect(choose(offered)).rejects.toBeInstanceOf(StorageConflictChangedError)

    expect([...((await installed.store.readFig('canvas-1')) ?? [])]).toEqual([1, 2, 3])
    // Synced as the later save the server holds.
    expect([...(installed.provider.documents.get('canvas-1')?.bytes ?? [])]).toEqual([1, 2, 3])
    expect(await installed.store.getMeta('canvas-1')).toMatchObject({
      syncStatus: 'synced',
      syncedRemoteRevision: installed.provider.documents.get('canvas-1')?.revision
    })
  })
})

describe('taking the stored version while a later save of the copy uploads around its last check', () => {
  test.each([
    ['before', true],
    ['after', false]
  ])(
    'leaves the copy as that upload left it when it lands %s the queue is read',
    async (_when, landedBefore) => {
      const offered = await namedConflict()
      const [conflicting] = await getOutbox().list()
      let armed = false
      let removed = false
      // While Use Cloud downloads, another window replaces with the conflicting save.
      const getDocument = installed.provider.adapter.getDocument.bind(installed.provider.adapter)
      spyOn(installed.provider.adapter, 'getDocument').mockImplementationOnce(async (...args) => {
        const downloaded = await getDocument(...args)
        await replaceStoredVersion('canvas-1', offered)
        await drain()
        // A save made on what that stored uploads too, and another is queued after it.
        await save('canvas-1', [1, 2, 2])
        setOnline(false)
        await persistStorageCanvasLocally({
          ...location,
          canvasId: 'canvas-1',
          name: 'Design',
          figBytes: new Uint8Array([1, 2, 3]),
          coverBytes: null
        })
        armed = true
        return downloaded
      })
      const removeUnlessChanged = getOutbox().removeUnlessChanged.bind(getOutbox())
      spyOn(getOutbox(), 'removeUnlessChanged').mockImplementation(async (id, matches) => {
        const outcome = await removeUnlessChanged(id, matches)
        // Only Use Cloud's own removal: the engine removes its jobs the same way.
        removed ||= armed && id === conflicting?.id
        return outcome
      })
      // The first time Use Cloud reads the queue after removing the conflicting save, that later
      // save uploads: either before the read sees it, or just after.
      const read = queued.queuedSaves
      spyOn(queued, 'queuedSaves').mockImplementation(async (outbox, canvasId) => {
        if (!removed) return read(outbox, canvasId)
        removed = false
        armed = false
        const before = await read(outbox, canvasId)
        setOnline(true)
        await drain()
        return landedBefore ? read(outbox, canvasId) : before
      })

      await takeStoredVersion('canvas-1', offered).catch((error: unknown) => {
        if (!(error instanceof StorageConflictChangedError)) throw error
      })

      expect([...(installed.provider.documents.get('canvas-1')?.bytes ?? [])]).toEqual([1, 2, 3])
      expect([...((await installed.store.readFig('canvas-1')) ?? [])]).toEqual([1, 2, 3])
      expect(await installed.store.getMeta('canvas-1')).toMatchObject({
        syncStatus: 'synced',
        syncedRemoteRevision: installed.provider.documents.get('canvas-1')?.revision
      })
    }
  )
})

describe('taking the stored version with a later save of the copy queued', () => {
  test.each([1, 2, 3])(
    'leaves that save synced when it uploads after read %i',
    async (lastRead) => {
      const offered = await namedConflict()
      const [conflicting] = await getOutbox().list()
      // Another window opened the stored version and saves on it, offline, setting the conflicting
      // save aside.
      setOnline(false)
      await persistStorageCanvasLocally({
        ...location,
        canvasId: 'canvas-1',
        name: 'Design',
        figBytes: new Uint8Array([9, 1]),
        coverBytes: null,
        base: { localRevision: null, remoteRevision: 'r2' }
      })
      let removed = false
      let reads = 0
      const removeUnlessChanged = getOutbox().removeUnlessChanged.bind(getOutbox())
      spyOn(getOutbox(), 'removeUnlessChanged').mockImplementation(async (id, matches) => {
        const outcome = await removeUnlessChanged(id, matches)
        removed ||= id === conflicting?.id
        return outcome
      })
      // Once Use Cloud removed the conflicting save, the queue it reads last decides the state it
      // leaves; the later save uploads just after that read.
      const read = queued.queuedSaves
      spyOn(queued, 'queuedSaves').mockImplementation(async (outbox, canvasId) => {
        const saves = await read(outbox, canvasId)
        if (removed && ++reads === lastRead) {
          setOnline(true)
          await drain()
        }
        return saves
      })

      // It may refuse, when it sees the upload before writing the stored version.
      await takeStoredVersion('canvas-1', offered).catch((error: unknown) => {
        if (!(error instanceof StorageConflictChangedError)) throw error
      })

      expect(await getOutbox().list()).toEqual([])
      expect([...(installed.provider.documents.get('canvas-1')?.bytes ?? [])]).toEqual([9, 1])
      expect(await installed.store.getMeta('canvas-1')).toMatchObject({ syncStatus: 'synced' })
    }
  )
})
