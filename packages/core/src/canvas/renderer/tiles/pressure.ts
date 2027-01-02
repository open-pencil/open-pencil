import type { ResourceCache } from '#core/cache/resource'

import type { CachedTile } from './cache'
import { abandonCachedHistory, abandonHeldImages, heldImageWeight } from './held-image'

type Entries = ResourceCache<string, CachedTile>

/** Free historical textures before evicting any more current tiles. */
export function releaseTileHistory(entries: Entries, excess: number, installing?: string): void {
  if (excess <= 0) return
  const victims: Array<[string, CachedTile]> = []
  for (const [id, entry] of entries.leastRecentFirst()) {
    if (excess <= 0) break
    const saving = heldImageWeight(entry)
    if (id === installing || !saving) continue
    victims.push([id, entry])
    excess -= saving
  }
  if (!victims.length) return
  // Refreshing the captured weight through ResourceCache.set makes an entry recent.
  // Preserve the frame's original eviction order: freeing a cold tile's history
  // must not promote it over the current tiles that need the newly freed space.
  const order = Array.from(entries.leastRecentFirst(), ([id]) => id)
  for (const [id, entry] of victims) {
    abandonCachedHistory(entry)
    entries.set(id, entry)
  }
  for (const id of order) entries.get(id)
}

/**
 * Free room for a rendered tile, first from cold unshown tiles. Before the LRU
 * would evict active tiles, sacrifice history rather than current coverage.
 * Returns whether the incoming entry gave up its prior textures.
 */
export function makeTileRoom(
  entries: Entries,
  id: string,
  entry: CachedTile,
  replaced: CachedTile | undefined,
  frameStart: number,
  watchedLevels: ReadonlySet<number>
): boolean {
  const excess = () =>
    entries.weight +
    Math.max(1, entry.bytes) -
    (replaced ? Math.max(1, replaced.bytes) : 0) -
    entries.capacity
  let remaining = excess()
  if (remaining <= 0) return false
  const victims: string[] = []
  for (const [candidateId, candidate] of entries.leastRecentFirst()) {
    if (remaining <= 0) break
    if (
      candidate.shown ||
      candidateId === id ||
      candidate.lastUsed > frameStart ||
      watchedLevels.has(candidate.key.level)
    )
      continue
    victims.push(candidateId)
    remaining -= Math.max(1, candidate.bytes)
  }
  for (const victim of victims) entries.delete(victim)
  if (remaining <= 0) return false
  const abandoned = abandonHeldImages(entry)
  releaseTileHistory(entries, excess(), id)
  return abandoned
}
