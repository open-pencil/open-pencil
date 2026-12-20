import { RELAY_CLOSE } from '#cloud/contract'

import { ticketIds, type RelayAuthorization } from './authorize'
import type { RelayPeer, RelaySocket } from './connection'
import type { RelayErrorIds } from './options'
import type { Room } from './room'

/**
 * Raises the room to `format`, the newest an editor of its document records it in. An editor that
 * joined converted the room to its format, so editors from older builds would write the old one
 * back: they are closed, to connect again with tickets that now only view.
 */
function raiseFormat(room: Room, format: number) {
  if (format <= room.format) return
  room.format = format
  for (const other of room.peers.values()) {
    if (belowFormat(room, other.authorization))
      other.socket.close(RELAY_CLOSE.outdated, 'A newer build edits this room')
  }
}

/**
 * Raises the room to the newest format the document records an editor's ticket for, which may be
 * newer than every editor in the room when that ticket's editor has not joined yet. A room is held
 * to it as its document loads and as each peer joins, so an older build's earlier ticket no longer
 * edits.
 */
export async function holdToRecordedFormat(
  room: Room,
  recorded: ((documentId: string) => Promise<number>) | undefined
) {
  raiseFormat(room, (await recorded?.(room.identity.documentId)) ?? 0)
}

/** Whether an editor's build records the document in a format older than the room's. */
function belowFormat(room: Room, authorization: RelayAuthorization): boolean {
  return authorization.permission === 'edit' && authorization.treeFormat < room.format
}

/**
 * Whether a peer's writes reach the room: an editor's at the room's format. An editor below it
 * writes nothing, as a viewer does, while its socket closes.
 */
export function mayWrite(room: Room, authorization: RelayAuthorization): boolean {
  return authorization.permission === 'edit' && !belowFormat(room, authorization)
}

/**
 * Whether a peer may be in the room at its build's format. A room starts from the newest format
 * the document records an editor's ticket for, so a ticket issued before a newer build edited it
 * no longer edits. An editor below the room's format is turned away; a newer one raises it.
 * Viewers write nothing and are let be.
 */
export function admitsFormat(
  room: Room,
  socket: RelaySocket,
  authorization: RelayAuthorization
): boolean {
  if (authorization.permission === 'edit') raiseFormat(room, authorization.treeFormat)
  if (!belowFormat(room, authorization)) return true
  socket.close(RELAY_CLOSE.outdated, 'A newer build edits this room')
  return false
}

/**
 * Whether a peer of the room may stay with the ticket it refreshed. A newer build may have an edit
 * ticket and not have joined yet, so the document's recorded format holds the peer as it holds one
 * that joins; when it cannot be read, the room's own format still does.
 */
export async function keepsFormat(
  room: Room,
  peer: Pick<RelayPeer, 'socket' | 'authorization'>,
  recorded: ((documentId: string) => Promise<number>) | undefined,
  report: (message: string, error: unknown, ids: RelayErrorIds) => void
): Promise<boolean> {
  await holdToRecordedFormat(room, recorded).catch((error: unknown) =>
    report('Reading the format a document records failed', error, ticketIds(peer.authorization))
  )
  return admitsFormat(room, peer.socket, peer.authorization)
}

/** An older editor never stays beside a newer one, so the editors a relay resumes share one. */
export function resumeFormat(room: Room, authorization: RelayAuthorization) {
  if (authorization.permission === 'edit')
    room.format = Math.max(room.format, authorization.treeFormat)
}
