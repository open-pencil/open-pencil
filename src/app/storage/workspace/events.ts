import * as v from 'valibot'

import { IS_BROWSER } from '@open-pencil/core/constants'

import type { StorageLocation } from '@/app/integrations/storage/types'

export type StorageWorkspaceEvent = StorageLocation & {
  documentId?: string
  kind: 'changed' | 'synced'
}

type StorageWorkspaceListener = (event: StorageWorkspaceEvent) => void

/**
 * How events reach the other windows of the app and come from them: the queue and the copies are
 * shared, so a save one window's engine parks or uploads may be another window's.
 */
export type StorageWorkspaceRelay = {
  post(event: StorageWorkspaceEvent): void
  /** Hands over what other windows post, unchecked; returns a function that stops listening. */
  listen(receive: (data: unknown) => void): () => void
}

/** The channel storage events reach the other windows of the same origin over. */
const STORAGE_EVENTS_CHANNEL = 'open-pencil:storage:workspace-events'

const storageWorkspaceEventSchema = v.object({
  providerId: v.string(),
  profileId: v.optional(v.string()),
  containerId: v.optional(v.string()),
  documentId: v.optional(v.string()),
  kind: v.picklist(['changed', 'synced'])
})

/** The other windows of this origin, over a BroadcastChannel; none outside a browser. */
function windowsRelay(): StorageWorkspaceRelay | null {
  if (!IS_BROWSER || typeof BroadcastChannel === 'undefined') return null
  const channel = new BroadcastChannel(STORAGE_EVENTS_CHANNEL)
  return {
    post: (event) => channel.postMessage(event),
    listen(receive) {
      const onMessage = (message: MessageEvent<unknown>) => receive(message.data)
      channel.addEventListener('message', onMessage)
      return () => {
        channel.removeEventListener('message', onMessage)
        channel.close()
      }
    }
  }
}

/**
 * Storage events of one window: each emitted event reaches its own listeners and, through `relay`,
 * the other windows' listeners. One that arrives from another window is delivered here only, never
 * sent on, so windows do not echo each other.
 */
export function createStorageWorkspaceEvents(relay: StorageWorkspaceRelay | null) {
  const listeners = new Set<StorageWorkspaceListener>()

  function deliver(event: StorageWorkspaceEvent) {
    for (const listener of listeners) {
      try {
        listener(event)
      } catch (error) {
        console.error('[Storage] Workspace event listener failed:', error)
      }
    }
  }

  function hear(from: StorageWorkspaceRelay | null) {
    return from?.listen((data) => {
      const parsed = v.safeParse(storageWorkspaceEventSchema, data)
      if (parsed.success) deliver(parsed.output)
    })
  }

  let current = relay
  let stopHearing = hear(current)
  return {
    emit(event: StorageWorkspaceEvent) {
      deliver(event)
      current?.post(event)
    },
    on(listener: StorageWorkspaceListener): () => void {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    /** Reaches other windows through `next` from now on, closing the one before; listeners stay. */
    connect(next: StorageWorkspaceRelay | null) {
      stopHearing?.()
      current = next
      stopHearing = hear(next)
    }
  }
}

// The page's own, for as long as the page lives: the browser closes its channel with the page.
const workspaceEvents = createStorageWorkspaceEvents(windowsRelay())

export function emitStorageWorkspaceEvent(event: StorageWorkspaceEvent): void {
  workspaceEvents.emit(event)
}

export function onStorageWorkspaceEvent(listener: StorageWorkspaceListener): () => void {
  return workspaceEvents.on(listener)
}

/** Reaches other windows through `relay`, as tests wire windows together; null for none. */
export function relayStorageWorkspaceEventsForTests(relay: StorageWorkspaceRelay | null): void {
  workspaceEvents.connect(relay)
}
