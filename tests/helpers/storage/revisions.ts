import { afterEach, beforeEach, mock, spyOn } from 'bun:test'

import { createDeferred } from '@open-pencil/std/async'

import {
  resetStorageProviderRegistryForTests,
  StorageDocumentInTrashError,
  StorageProviderRegistry,
  StorageRevisionConflictError,
  type StorageAdapter,
  type StorageLocation
} from '@/app/integrations/storage'
import type { StorageLayerStatus } from '@/app/integrations/storage/types'
import { createMemoryLocalCanvasStore, type LocalCanvasStore } from '@/app/storage/local-store'
import { resetLocalCanvasStoreForTests } from '@/app/storage/local-store/store'
import {
  createMemoryOutbox,
  getOutbox,
  kickSyncEngine,
  persistStorageCanvasLocally,
  readStorageConflict,
  resetOutboxForTests,
  type StorageConflict
} from '@/app/storage/sync'
import { runnableJobs } from '@/app/storage/sync/types'

type Hold = { reached: () => void; release: Promise<undefined> }

/** A pause for the provider, and what a test sees of it: when it is reached, and its release. */
function createHold() {
  const reached = createDeferred<undefined>()
  const release = createDeferred<undefined>()
  return {
    hold: { reached: () => reached.resolve(undefined), release: release.promise },
    control: { reached: reached.promise, release: () => release.resolve(undefined) }
  }
}

/** A provider that keeps revisions and refuses writes based on a stale one, as Cloud does. */
export function revisionedProvider() {
  const documents = new Map<string, { bytes: Uint8Array; revision: string; name: string }>()
  let counter = 0
  const writes: { id: string; base: string | null }[] = []
  /** The cover each write carried, by write. */
  const covers: (number[] | null)[] = []
  /** The layers with a status each write carried, by write. */
  const statuses: (StorageLayerStatus[] | undefined)[] = []
  // The Cloud adapter can report a conflict without being able to name the newer revision.
  let conflictsNameRevision = true
  /** Ids of documents in the provider's Trash, which take no saves. */
  const trashed = new Set<string>()
  /** The next write waits for this before it is stored, and says it arrived through `reached`. */
  let held: Hold | null = null
  /** The next read waits for this before it answers. */
  let heldRead: Hold | null = null
  const adapter: StorageAdapter = {
    async testConnection() {
      return { ok: true, message: '' }
    },
    async listDocuments() {
      return [...documents].map(([id, document]) => ({
        id,
        name: document.name,
        updatedAt: '',
        revision: document.revision
      }))
    },
    async getDocument(id) {
      const hold = heldRead
      heldRead = null
      if (hold) {
        hold.reached()
        await hold.release
      }
      const document = documents.get(id)
      if (!document) throw new Error('missing')
      return { bytes: document.bytes, revision: document.revision }
    },
    async putDocument(id, bytes, metadata, _progress, options) {
      const hold = held
      held = null
      if (hold) {
        hold.reached()
        await hold.release
      }
      const current = documents.get(id)
      const base = options?.baseRevision ?? null
      writes.push({ id, base })
      if (trashed.has(id)) throw new StorageDocumentInTrashError('In Trash')
      covers.push(options?.cover ? [...options.cover] : null)
      statuses.push(options?.statuses)
      if (current && current.revision !== base) {
        throw new StorageRevisionConflictError(conflictsNameRevision ? current.revision : null)
      }
      counter += 1
      documents.set(id, {
        bytes: new Uint8Array(bytes),
        revision: `r${counter}`,
        name: metadata.name
      })
      return { revision: `r${counter}` }
    },
    async deleteDocument(id) {
      documents.delete(id)
    },
    async getUsage() {
      return { bytesUsed: 0, objectCount: 0, documentCount: documents.size }
    }
  }
  return {
    adapter,
    documents,
    writes,
    covers,
    statuses,
    trashed,
    hideConflictRevisions() {
      conflictsNameRevision = false
    },
    /** Someone else saves a new revision on the provider. */
    saveElsewhere(id: string, bytes: Uint8Array) {
      counter += 1
      const name = documents.get(id)?.name ?? id
      documents.set(id, { bytes, revision: `r${counter}`, name })
    },
    /**
     * Holds the next write until `release` is called; `reached` settles once it is waiting, so a
     * test can act while an upload is on its way.
     */
    holdNextWrite() {
      const { hold, control } = createHold()
      held = hold
      return control
    },
    /** Holds the next read the same way, so a test can act while a download is on its way. */
    holdNextRead() {
      const { hold, control } = createHold()
      heldRead = hold
      return control
    }
  }
}

export type RevisionedProvider = ReturnType<typeof revisionedProvider>

/** A memory copy store and outbox, with `provider` registered for `location`. */
export function installRevisionedStorage(location: StorageLocation): {
  store: LocalCanvasStore
  provider: RevisionedProvider
} {
  const store = createMemoryLocalCanvasStore()
  const provider = revisionedProvider()
  resetLocalCanvasStoreForTests(store)
  resetOutboxForTests(createMemoryOutbox())
  resetStorageProviderRegistryForTests(
    new StorageProviderRegistry([
      {
        id: location.providerId,
        label: 'Test provider',
        description: '',
        preferenceFields: [],
        credentialFields: [],
        createAdapter: () => provider.adapter
      }
    ])
  )
  return { store, provider }
}

export function resetRevisionedStorage() {
  resetLocalCanvasStoreForTests()
  resetOutboxForTests()
  resetStorageProviderRegistryForTests()
}

/** Runs the sync engine until the outbox has no work it can do now. */
export async function drainStorageSync() {
  for (let round = 0; round < 200; round++) {
    await kickSyncEngine()
    const ready = runnableJobs(await getOutbox().list()).filter(
      (job) => job.nextAttemptAt <= Date.now()
    )
    if (ready.length === 0) return
    // A pump already in flight owns the queue; let it finish before checking again.
    await new Promise((resolve) => {
      setTimeout(resolve, 1)
    })
  }
  throw new Error('The sync engine did not settle')
}

/** The conflict of document `id` as a choice offered now is for; the document must have one. */
export async function offeredConflict(id: string): Promise<StorageConflict> {
  const conflict = await readStorageConflict(id)
  if (!conflict) throw new Error(`${id} has no conflict`)
  return conflict
}

/**
 * Revisioned storage at `location`, installed before each test and removed after it: what is
 * installed, and a save of `bytes` that the queue then drains.
 */
export function useRevisionedStorage(location: StorageLocation) {
  const installed = {} as ReturnType<typeof installRevisionedStorage>
  beforeEach(() => {
    Object.assign(installed, installRevisionedStorage(location))
  })
  afterEach(() => {
    // The spies a test set on what was installed go with it.
    mock.restore()
    resetRevisionedStorage()
  })
  async function save(canvasId: string, bytes: number[]) {
    await persistStorageCanvasLocally({
      ...location,
      canvasId,
      name: 'Design',
      figBytes: new Uint8Array(bytes),
      coverBytes: null
    })
    await drainStorageSync()
  }
  return { installed, save }
}

/** The next write to `store`'s document states waits for `meanwhile`, as another window's work. */
export function duringNextStateWrite(store: LocalCanvasStore, meanwhile: () => Promise<unknown>) {
  const updateMeta = store.updateMeta.bind(store)
  spyOn(store, 'updateMeta').mockImplementationOnce(async (...args) => {
    await meanwhile()
    return updateMeta(...args)
  })
}
