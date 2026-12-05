import { createDeferred } from '@open-pencil/std/async'
import { untilAborted } from '@open-pencil/std/timing'

import type { DocumentSourceIdentity } from '@/app/document/io/types'
import type { EditorPreparationHandle } from '@/app/editor/preparation/types'
import type { EditorStore } from '@/app/editor/session'
import { fileIdentitiesMatch, hasFileIdentity } from '@/app/tabs/open/identity'

export function createPendingFileOpen(
  identity: DocumentSourceIdentity,
  store: EditorStore,
  load: EditorPreparationHandle
) {
  const completion = createDeferred<undefined>()
  void completion.promise.catch(() => undefined)
  let callers = 0
  let cancelledByCallers = false
  let settled = false

  function join(signal?: AbortSignal) {
    // Reserve the caller while the decision is still serialized.
    callers++
    return async () => {
      try {
        await (signal ? untilAborted(completion.promise, signal) : completion.promise)
        return store
      } finally {
        callers--
        if (callers === 0 && signal?.aborted && !settled) {
          cancelledByCallers = true
          load.cancel('user')
          // The last caller can retry as soon as its aborted request finishes.
          await completion.promise.catch(() => undefined)
        }
      }
    }
  }

  return {
    identity,
    store,
    join,
    completion: completion.promise,
    get cancelledByCallers() {
      return cancelledByCallers
    },
    resolve() {
      settled = true
      completion.resolve(undefined)
    },
    reject(error: unknown) {
      settled = true
      completion.reject(error)
    }
  }
}

type PendingOpen = ReturnType<typeof createPendingFileOpen>

export function createFileOpenCoordinator() {
  const pending: PendingOpen[] = []
  let decisionTail = Promise.resolve()

  async function decide<T>(operation: () => Promise<T>): Promise<T> {
    const previous = decisionTail
    let release: () => void = () => undefined
    decisionTail = new Promise<void>((resolve) => {
      release = resolve
    })
    await previous
    try {
      return await operation()
    } finally {
      release()
    }
  }

  async function findPending(identity: DocumentSourceIdentity): Promise<PendingOpen | null> {
    if (!hasFileIdentity(identity)) return null
    for (const candidate of pending) {
      if (await fileIdentitiesMatch(candidate.identity, identity)) return candidate
    }
    return null
  }

  function add(entry: PendingOpen) {
    pending.push(entry)
  }

  function remove(entry: PendingOpen) {
    const index = pending.indexOf(entry)
    if (index !== -1) pending.splice(index, 1)
  }

  return { add, decide, findPending, remove }
}
