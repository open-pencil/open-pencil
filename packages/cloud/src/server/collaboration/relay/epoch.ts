import { RELAY_CLOSE } from '#cloud/contract'

import { ticketIds, type RelayAuthorization } from './authorize'
import type { RelayPeer } from './connection'
import { keepsFormat } from './format'
import type { CollaborationRelayOptions, RelayErrorIds } from './options'
import type { Room } from './room'

/** Whether the document has left the room a ticket is for: restored, or someone lost access. */
export function isReplaced(
  authorization: RelayAuthorization,
  epoch: number | null | undefined
): boolean {
  return epoch != null && authorization.roomEpoch < epoch
}

/**
 * Whether a peer of the room may stay with the ticket it refreshed, which is held to what admits
 * a new one: the document is still there and in this room, and its build records the room's
 * format. Otherwise its socket is told to close. A lookup that fails keeps the peer, as its ticket
 * is one the server just issued.
 */
export async function mayStay(
  room: Room,
  peer: Pick<RelayPeer, 'socket' | 'authorization'>,
  lookups: Pick<CollaborationRelayOptions, 'currentRoomEpoch' | 'currentRoomFormat'>,
  report: (message: string, error: unknown, ids: RelayErrorIds) => void
): Promise<boolean> {
  const { authorization, socket } = peer
  const epoch = await lookups
    .currentRoomEpoch?.(authorization.documentId)
    .catch((error: unknown) => {
      report('Reading the room of a document failed', error, ticketIds(authorization))
      return undefined
    })
  if (epoch === null) {
    socket.close(RELAY_CLOSE.unauthorized, 'The document was deleted')
    return false
  }
  if (isReplaced(authorization, epoch)) {
    socket.close(RELAY_CLOSE.restored, 'The document was restored')
    return false
  }
  return keepsFormat(room, peer, lookups.currentRoomFormat, report)
}
