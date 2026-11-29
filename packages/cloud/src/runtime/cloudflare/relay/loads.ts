import type { RoomLoadRecord } from '#cloud/server'

const key = (roomId: string) => `room-load:${roomId}`

/**
 * Room load marks in the relay object's own storage, which outlasts the object being reset for
 * running out of memory. A mark is synced before the load goes on, so the reset cannot take it.
 */
export function durableRoomLoads(storage: DurableObjectStorage): RoomLoadRecord {
  return {
    async begin(roomId) {
      const earlier = (await storage.get<number>(key(roomId))) ?? 0
      await storage.put(key(roomId), earlier + 1)
      await storage.sync()
      return earlier
    },
    async held(roomId) {
      await storage.delete(key(roomId))
    },
    async failed(roomId) {
      const begun = (await storage.get<number>(key(roomId))) ?? 0
      if (begun > 1) await storage.put(key(roomId), begun - 1)
      else await storage.delete(key(roomId))
    }
  }
}
