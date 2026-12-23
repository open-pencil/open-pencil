import { spyOn } from 'bun:test'

import * as awarenessProtocol from 'y-protocols/awareness'
import * as Y from 'yjs'

import { connectCollabRoom } from '@open-pencil/collab'
import { createDeferred } from '@open-pencil/std/async'

import { electCloudSaver } from '@/app/cloud/rooms/saver'
import type { EditorStore } from '@/app/editor/session'
import type { LocalCanvasMeta, LocalCanvasStore } from '@/app/storage/local-store'

import {
  cleanups,
  cloudRoomId,
  openRoom,
  startRelay,
  until,
  type Relay
} from '#tests/helpers/collab/cloud'
import {
  drainStorageSync as drain,
  type RevisionedProvider
} from '#tests/helpers/storage/revisions'
import { binding } from '#tests/helpers/storage/windows'

/** The bytes of every revision `provider` stores from now on, and how many uploads it was sent. */
export function watchUploads(provider: RevisionedProvider) {
  const stores: number[][] = []
  let sent = 0
  const put = provider.adapter.putDocument.bind(provider.adapter)
  spyOn(provider.adapter, 'putDocument').mockImplementation(async (...args) => {
    sent++
    const written = await put(...args)
    stores.push([...args[1]])
    return written
  })
  return { stores, sent: () => sent }
}

/** `store` joins the stored document's room alone, so it saves for it. */
export async function joinAsSaver(store: EditorStore, roomIsCurrent?: () => Promise<boolean>) {
  const relay = await startRelay()
  const room = openRoom(relay, store, {
    documentId: binding.documentId,
    name: 'Grace',
    roomIsCurrent
  })
  await until(() => room.session.roomHasDocument() && store.state.autosaveEnabled)
  return relay
}

/**
 * An editor with a presence client lower than any tab's joins the room, so it saves for it while
 * there; `clientId` tells apart editors joining in turn, and `write` is what it puts in the room
 * as it joins.
 */
export function joinFirstEditor(relay: Relay, clientId = 1, write?: (ydoc: Y.Doc) => void) {
  const ydoc = new Y.Doc()
  ydoc.clientID = clientId
  write?.(ydoc)
  const awareness = new awarenessProtocol.Awareness(ydoc)
  const connection = connectCollabRoom({
    roomId: cloudRoomId(binding.documentId),
    ydoc,
    awareness,
    updatePeersList: () => undefined,
    joinRoom: relay.join(binding.documentId, 'Ann', 'edit', 'user')
  })
  awareness.setLocalStateField('user', { name: 'Ann', color: '#000' })
  let left = false
  const leave = async () => {
    if (left) return
    left = true
    await connection.room.leave()
    awareness.destroy()
    ydoc.destroy()
  }
  cleanups.push(leave)
  return { leave, ydoc }
}

/** The next listing of `provider`'s documents waits for `release`, as a slow server's does. */
export function holdNextListing(provider: RevisionedProvider) {
  const reached = createDeferred<undefined>()
  const released = createDeferred<undefined>()
  const list = provider.adapter.listDocuments.bind(provider.adapter)
  spyOn(provider.adapter, 'listDocuments').mockImplementationOnce(async () => {
    reached.resolve(undefined)
    await released.promise
    return list()
  })
  return { reached: reached.promise, release: () => released.resolve(undefined) }
}

/** Drains the queue until the room's saver has settled what it settles. */
export async function settle() {
  for (let round = 0; round < 3; round++) await drain()
}

/**
 * The next write to `store`'s copies waits for `release`, as a large save's does; `written` is the
 * copy it leaves.
 */
export function holdNextCopyWrite(store: LocalCanvasStore) {
  const reached = createDeferred<undefined>()
  const released = createDeferred<undefined>()
  const written = createDeferred<LocalCanvasMeta>()
  const writeCanvas = store.writeCanvas.bind(store)
  spyOn(store, 'writeCanvas').mockImplementationOnce(async (input) => {
    reached.resolve(undefined)
    await released.promise
    const meta = await writeCanvas(input)
    written.resolve(meta)
    return meta
  })
  return {
    reached: reached.promise,
    release: () => released.resolve(undefined),
    written: written.promise
  }
}

/** Whether the room elects `room`'s tab to save for it, as its presence says. */
export function isElected(room: ReturnType<typeof openRoom>): boolean {
  const { session } = room
  return (
    electCloudSaver(session.presence(), { clientId: session.clientId, canSave: true }) ===
    session.clientId
  )
}
