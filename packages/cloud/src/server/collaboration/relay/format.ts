import { RELAY_CLOSE } from '#cloud/contract'

import type { RelayAuthorization } from './authorize'
import type { RelaySocket } from './connection'
import type { Room } from './room'

/**
 * Whether an editor's build records the document in the room's newest format. An editor that
 * joined converted the room to its format, so one from an older build would write the old one
 * back: it is turned away, and editors already in the room from older builds are closed, to
 * connect again with tickets that now only view. Viewers write nothing and are let be.
 */
export function admitsFormat(
  room: Room,
  socket: RelaySocket,
  authorization: RelayAuthorization
): boolean {
  if (authorization.permission !== 'edit') return true
  if (authorization.treeFormat < room.format) {
    socket.close(RELAY_CLOSE.outdated, 'A newer build edits this room')
    return false
  }
  if (authorization.treeFormat === room.format) return true
  room.format = authorization.treeFormat
  for (const other of room.peers.values()) {
    if (other.authorization.permission !== 'edit') continue
    if (other.authorization.treeFormat < room.format)
      other.socket.close(RELAY_CLOSE.outdated, 'A newer build edits this room')
  }
  return true
}

/** An older editor never stays beside a newer one, so the editors a relay resumes share one. */
export function resumeFormat(room: Room, authorization: RelayAuthorization) {
  if (authorization.permission === 'edit')
    room.format = Math.max(room.format, authorization.treeFormat)
}
