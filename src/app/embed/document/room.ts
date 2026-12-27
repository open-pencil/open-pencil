import { AbortError, TimeoutError, withTimeout } from 'es-toolkit'

import { cloudTicketRelayJoin } from '@open-pencil/cloud/client'
import type { CollaborationTicket } from '@open-pencil/cloud/contract'
import {
  openCollabRoom,
  RELAY_SERVER_PEER,
  type CollabRoom,
  type RoomImageStore
} from '@open-pencil/collab'
import type { Editor } from '@open-pencil/core'
import { nextShownFrame } from '@open-pencil/vue/shared/frame'

import { embedRoomEditor } from '../editor'
import { unlessUnavailable } from './requests'
import { EmbedUnavailableError } from './source'

/** How a document's room is reached: tickets for it, and where its images load from. */
export type EmbedRoomAccess = {
  ticket: () => Promise<CollaborationTicket>
  images: RoomImageStore
}

/**
 * Keeps a document live while the embed shows it: its room, viewing it with no presence, so
 * editors' changes arrive and nobody sees the embed in the room. `holdsDocument` says the embed
 * already shows the document, which the room then follows rather than replaces. `onRestart` hears
 * the document moving to a new room, as after a restore, which the embed opens again.
 */
async function openRoom(
  editor: Editor,
  access: EmbedRoomAccess,
  { holdsDocument, onRestart }: { holdsDocument: boolean; onRestart: () => void }
): Promise<CollabRoom | null> {
  const first = await access.ticket()
  if (first.provider !== 'relay' || !first.serverURL) return null
  return openCollabRoom({
    roomId: first.roomId,
    editor: embedRoomEditor(editor),
    joinRoom: cloudTicketRelayJoin(first.serverURL, first, access.ticket, {
      onRestored: onRestart
    }),
    holdsDocument,
    images: { store: access.images, owner: editor },
    commentsOnServer: true,
    presence: false
  })
}

/**
 * Follows the room of a document the embed already shows, where the server has rooms. Without
 * one, or when joining fails, the embed still shows the document as it opened it.
 */
export async function followRoom(
  editor: Editor,
  access: EmbedRoomAccess,
  options: { collaboration: boolean; signal: AbortSignal; onRestart: () => void }
): Promise<CollabRoom | null> {
  const room = options.collaboration
    ? await openRoom(editor, access, { holdsDocument: true, onRestart: options.onRestart }).catch(
        (error: unknown) => {
          console.warn('[Embed] Joining the document’s room failed:', error)
          return null
        }
      )
    : null
  if (options.signal.aborted) room?.dispose()
  options.signal.throwIfAborted()
  return room
}

/** How long a room may take to answer and hand its document over before the embed gives up. */
const ROOM_DOCUMENT_TIMEOUT_MS = 20_000

type Wait = { deadline: number; signal: AbortSignal }

/**
 * Resolves once `ready` holds, checked now and on each event `subscribe` reports; rejects as
 * unavailable at the deadline, or with the signal's reason when it aborts.
 */
async function until(
  subscribe: (handler: () => void) => () => void,
  ready: () => boolean,
  { deadline, signal }: Wait
): Promise<void> {
  signal.throwIfAborted()
  let stop: (() => void) | undefined
  const arrived = new Promise<void>((resolve, reject) => {
    const check = () => {
      if (ready()) resolve()
    }
    stop = subscribe(check)
    signal.addEventListener(
      'abort',
      () => reject(signal.reason instanceof Error ? signal.reason : new AbortError()),
      { once: true }
    )
    check()
  })
  try {
    await withTimeout(() => arrived, Math.max(0, deadline - Date.now()))
  } catch (error) {
    throw error instanceof TimeoutError ? new EmbedUnavailableError({ cause: error }) : error
  } finally {
    stop?.()
  }
}

/**
 * Waits for the relay's own answer, not another viewer's, which may hold no document; then, when
 * the room holds a document, for it to reach the editor. A room that holds none has a new
 * document, which is empty.
 */
async function roomDocument(room: CollabRoom, wait: Wait): Promise<void> {
  let synced = false
  await until(
    (handler) =>
      room.connection.onSynced((peerId) => {
        if (peerId !== RELAY_SERVER_PEER) return
        synced = true
        handler()
      }),
    () => synced,
    wait
  )
  if (!room.roomHasDocument()) return
  await until(
    (handler) => room.onChange(handler),
    () => room.hasDocument(),
    wait
  )
}

/** Shows the first page fitted to the frame, once that fitted page is drawn. */
async function fitFirstPage(editor: Editor, signal: AbortSignal) {
  await editor.switchPage(editor.graph.getPages()[0]?.id ?? editor.graph.rootId, { signal })
  await nextShownFrame({ signal })
  editor.zoomToFit()
  await nextShownFrame({ signal })
}

/**
 * Opens a document from its room alone, as one nobody has saved yet, and fits its first page.
 * Without a room, or with a relay that does not answer in time, the document is unavailable.
 */
export async function openFromRoom(
  editor: Editor,
  access: EmbedRoomAccess,
  options: { collaboration: boolean; signal: AbortSignal; onRestart: () => void }
): Promise<CollabRoom> {
  const { signal } = options
  // A room the server refuses, as for a ticket it no longer honours, leaves the document unavailable.
  const room = options.collaboration
    ? await unlessUnavailable(
        openRoom(editor, access, { holdsDocument: false, onRestart: options.onRestart })
      )
    : null
  if (!room) throw new EmbedUnavailableError()
  try {
    // One budget for both: the relay answering, and the document arriving after it.
    await roomDocument(room, { deadline: Date.now() + ROOM_DOCUMENT_TIMEOUT_MS, signal })
    await fitFirstPage(editor, signal)
    // An editor opening the document as the relay answered sends its copy after: fit that too.
    if (!room.hasDocument()) {
      const stop = room.onChange(() => {
        if (!room.hasDocument()) return
        stop()
        void fitFirstPage(editor, signal).catch(() => undefined)
      })
    }
    return room
  } catch (error) {
    room.dispose()
    throw error
  }
}
