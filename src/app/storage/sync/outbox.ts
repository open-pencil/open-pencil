import type { DBSchema } from 'idb'

import { APP_DATABASE_NAMES, defineAppDatabase, connectAppDatabase } from '@/app/storage/idb'
import {
  inheritFromParent,
  makeJobId,
  supersedePutCanvasJobs,
  type OutboxJob
} from '@/app/storage/sync/types'

const STORE = 'jobs'

const outboxDatabase = defineAppDatabase<OutboxDatabase>({
  name: APP_DATABASE_NAMES.outbox,
  version: 1,
  callbacks: {
    upgrade(database) {
      if (!database.objectStoreNames.contains(STORE)) {
        database.createObjectStore(STORE, { keyPath: 'id' })
      }
    }
  }
})

interface OutboxDatabase extends DBSchema {
  jobs: {
    key: string
    value: OutboxJob
  }
}

export type OutboxEnqueueInput = Omit<
  OutboxJob,
  'id' | 'createdAt' | 'attempts' | 'nextAttemptAt'
> & {
  id?: string
  attempts?: number
  nextAttemptAt?: number
}

export type Outbox = {
  list(): Promise<OutboxJob[]>
  enqueue(job: OutboxEnqueueInput): Promise<OutboxJob>
  /**
   * Replaces a queued job while it still `matches`, in one step; one no longer queued stays gone.
   * Whether it was replaced.
   */
  update(job: OutboxJob, matches?: (queued: OutboxJob) => boolean): Promise<boolean>
  remove(id: string): Promise<void>
  /**
   * Removes job `id` unless it is still queued and no longer `matches`, in one step: false when it
   * is kept for that. One gone already, as a save made from it replaces it, needs no removing.
   */
  removeUnlessChanged(id: string, matches: (job: OutboxJob) => boolean): Promise<boolean>
  clear(): Promise<void>
}

function connectDatabase() {
  return connectAppDatabase(outboxDatabase)
}

function buildJob(partial: OutboxEnqueueInput): OutboxJob {
  return {
    id: partial.id ?? makeJobId(),
    canvasId: partial.canvasId,
    type: partial.type,
    revision: partial.revision,
    parentRevision: partial.parentRevision,
    baseRevision: partial.baseRevision,
    ancestorRevisions: partial.ancestorRevisions,
    conflict: partial.conflict,
    name: partial.name,
    room: partial.room,
    createdAt: Date.now(),
    attempts: partial.attempts ?? 0,
    nextAttemptAt: partial.nextAttemptAt ?? Date.now()
  }
}

/**
 * Queue with the new job applied: a putCanvas job replaces the saves it was made from, taking
 * what they built on, and only one delete per canvas survives (latest wins).
 */
function withJobQueued(queue: OutboxJob[], job: OutboxJob): { queue: OutboxJob[]; job: OutboxJob } {
  let next = queue
  const queuedJob = inheritFromParent(queue, job)
  if (job.type === 'putCanvas') {
    next = supersedePutCanvasJobs(next, job)
  }
  next = next.filter(
    (queued) =>
      !(queued.canvasId === job.canvasId && queued.type === job.type && queued.type !== 'putCanvas')
  )
  return { queue: [...next, queuedJob], job: queuedJob }
}

export function createMemoryOutbox(): Outbox {
  let jobs: OutboxJob[] = []

  return {
    async list() {
      return [...jobs].sort((left, right) => left.createdAt - right.createdAt)
    },
    async enqueue(partial) {
      const queued = withJobQueued(jobs, buildJob(partial))
      jobs = queued.queue
      return queued.job
    },
    async update(job, matches = () => true) {
      const queued = jobs.find((candidate) => candidate.id === job.id)
      if (!queued || !matches(queued)) return false
      jobs = jobs.map((candidate) => (candidate.id === job.id ? job : candidate))
      return true
    },
    async remove(id) {
      jobs = jobs.filter((job) => job.id !== id)
    },
    async removeUnlessChanged(id, matches) {
      const job = jobs.find((candidate) => candidate.id === id)
      if (job && !matches(job)) return false
      jobs = jobs.filter((candidate) => candidate.id !== id)
      return true
    },
    async clear() {
      jobs = []
    }
  }
}

export function createIdbOutbox(): Outbox {
  const database = connectDatabase()

  return {
    async list() {
      const all = await (await database.open()).getAll(STORE)
      return all.sort((left, right) => left.createdAt - right.createdAt)
    },

    async enqueue(partial) {
      // Read and write in ONE transaction so concurrent enqueues can't compute
      // supersession from the same stale snapshot (duplicate/stale jobs).
      const transaction = (await database.open()).transaction(STORE, 'readwrite')
      const store = transaction.objectStore(STORE)
      const existing = await store.getAll()
      const { queue: next, job } = withJobQueued(existing, buildJob(partial))
      for (const queued of existing) {
        if (!next.some((candidate) => candidate.id === queued.id)) {
          await store.delete(queued.id)
        }
      }
      await store.put(job)
      await transaction.done
      return job
    },

    async update(job, matches = () => true) {
      // A job a newer save replaced while it ran stays gone.
      const transaction = (await database.open()).transaction(STORE, 'readwrite')
      const queued = await transaction.store.get(job.id)
      const replaced = queued !== undefined && matches(queued)
      if (replaced) await transaction.store.put(job)
      await transaction.done
      return replaced
    },

    async remove(id) {
      await (await database.open()).delete(STORE, id)
    },

    async removeUnlessChanged(id, matches) {
      const transaction = (await database.open()).transaction(STORE, 'readwrite')
      const job = await transaction.store.get(id)
      const kept = job !== undefined && !matches(job)
      if (job && !kept) await transaction.store.delete(id)
      await transaction.done
      return !kept
    },

    async clear() {
      await (await database.open()).clear(STORE)
    }
  }
}

let outboxSingleton: Outbox | null = null

export function resetOutboxForTests(outbox?: Outbox) {
  outboxSingleton = outbox ?? null
}

export function getOutbox(): Outbox {
  if (outboxSingleton) return outboxSingleton
  try {
    if (typeof indexedDB !== 'undefined') {
      outboxSingleton = createIdbOutbox()
      return outboxSingleton
    }
  } catch (error) {
    console.warn('[Storage] Outbox IDB unavailable, using memory:', error)
  }
  outboxSingleton = createMemoryOutbox()
  return outboxSingleton
}
