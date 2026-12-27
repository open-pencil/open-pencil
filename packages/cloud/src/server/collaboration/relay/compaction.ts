import type { RoomContent } from './room'

/**
 * How much a room grows past its last compaction before the relay asks an editor for its copy:
 * a share of its size, and at least `COMPACTION_GROWTH_BYTES`, so a small room is not compacted
 * after every few edits.
 */
const COMPACTION_GROWTH_SHARE = 0.25
const COMPACTION_GROWTH_BYTES = 1024 * 1024
/**
 * The least growth that asks for a compaction as a room nears its limit, as a share of the limit:
 * there the relay asks once the room has grown by half the room it had left, and a full room
 * takes nothing more until a compaction frees it.
 */
const COMPACTION_LEAST_SHARE = 1 / 64

/**
 * Whether the room deleted something since its last compaction and has grown well past it: an
 * editor's copy is collected of what the room deleted, which the relay's encoded room keeps
 * (`RoomState`), and asking for it costs a pass over the whole room. A room nearing its limit
 * asks sooner, each time it has grown by half the room it had left, and within the least step
 * of its limit, on any deletion, which may be all that still fits.
 */
export function compactionDue(content: RoomContent, maximumRoomBytes: number): boolean {
  if (content.deletions <= content.compactedDeletions) return false
  const least = maximumRoomBytes * COMPACTION_LEAST_SHARE
  const { bytes } = content.state
  if (maximumRoomBytes - bytes < least) return true
  const left = maximumRoomBytes - content.compactedBytes
  const growth = Math.min(
    Math.max(COMPACTION_GROWTH_BYTES, content.compactedBytes * COMPACTION_GROWTH_SHARE),
    Math.max(least, left / 2)
  )
  return bytes >= content.compactedBytes + growth
}
