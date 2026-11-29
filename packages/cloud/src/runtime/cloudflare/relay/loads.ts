import type { RoomLoadRecord } from '#cloud/server'

const key = (roomId: string) => `room-load:${roomId}`

/**
 * How long a room's marks count after its latest load began. A mark left by a store that failed
 * while clearing it refuses a healthy room for this long at most, while a room that ends its relay
 * on every load is read twice in each such span rather than for every reconnect.
 */
export const ROOM_LOAD_MARK_MS = 60 * 60 * 1000

type Marks = { begun: number; at: number }

/**
 * Room load marks in the relay object's own storage, which outlasts the object being reset for
 * running out of memory. A mark is synced before the load goes on, so the reset cannot take it.
 */
export function durableRoomLoads(
  storage: DurableObjectStorage,
  now: () => number = Date.now
): RoomLoadRecord {
  async function current(roomId: string) {
    const marks = await storage.get<Marks>(key(roomId))
    return marks && now() - marks.at < ROOM_LOAD_MARK_MS ? marks.begun : 0
  }
  return {
    async begin(roomId) {
      const earlier = await current(roomId)
      await storage.put<Marks>(key(roomId), { begun: earlier + 1, at: now() })
      await storage.sync()
      return earlier
    },
    async held(roomId) {
      await storage.delete(key(roomId))
    },
    async failed(roomId) {
      const begun = await current(roomId)
      if (begun > 1) await storage.put<Marks>(key(roomId), { begun: begun - 1, at: now() })
      else await storage.delete(key(roomId))
    }
  }
}
