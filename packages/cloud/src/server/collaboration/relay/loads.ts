/**
 * Marks of the loads a relay began on each room, kept where they outlast the relay: a runtime may
 * end a relay in the middle of loading a room, as a Durable Object out of memory is reset, and its
 * peers then reconnect and load the room again. A room that keeps ending its relay as it loads is
 * refused instead of loaded once more for every reconnect.
 */
export type RoomLoadRecord = {
  /** How many loads of the room began and never held. */
  unheld(roomId: string): Promise<number>
  /** Marks a load of the room as begun, before the relay reads the room. */
  begin(roomId: string): Promise<void>
  /** Clears the room's marks once a load held: the relay went on to handle the room. */
  held(roomId: string): Promise<void>
  /**
   * Takes back one load's mark when its read failed and the relay outlived it: the marks of loads
   * that ended the relay still count.
   */
  failed(roomId: string): Promise<void>
}

/** How many loads in a row may end their relay before the room is refused. */
export const UNHELD_LOADS_REFUSED = 2

/** A room whose last loads each ended the relay before it handled anything. */
export class RoomLoadRefusedError extends Error {
  constructor(roomId: string, unheld: number) {
    super(`Room ${roomId} ended its relay on each of its last ${unheld} loads`)
    this.name = 'RoomLoadRefusedError'
  }
}

/**
 * Marks a load of the room as begun in the runtime's record, refusing a room whose last loads each
 * ended the relay before they held. Whether the load is marked, so the relay clears it once held.
 */
export async function beginRoomLoad(
  record: RoomLoadRecord | undefined,
  roomId: string
): Promise<boolean> {
  if (!record) return false
  // A refused load marks nothing, so refusing a room does not keep its marks from lapsing.
  const unheld = await record.unheld(roomId)
  if (unheld >= UNHELD_LOADS_REFUSED) throw new RoomLoadRefusedError(roomId, unheld)
  await record.begin(roomId)
  return true
}
