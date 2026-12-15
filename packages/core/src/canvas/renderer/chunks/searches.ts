import { ResourceCache } from '#core/cache/resource'

import type { RenderChunk } from './build'

export interface ChunkSearch {
  chunks: readonly RenderChunk[]
  backdropReach: number
}

export interface ChunkSearchLimits {
  searches: number
  chunkReferences: number
}

export type ChunkSearchCache = ResourceCache<string, ChunkSearch>

// Up to 8 MB of chunk references on a 64-bit engine, half that under pointer compression. A
// tile's search also keeps a painter-ordered copy while it is remembered, up to as much again.
const DEFAULT_LIMITS: ChunkSearchLimits = { searches: 4096, chunkReferences: 1 << 20 }

export function createChunkSearchCache({
  searches,
  chunkReferences
}: ChunkSearchLimits = DEFAULT_LIMITS): ChunkSearchCache {
  return new ResourceCache({
    maxEntries: searches,
    maxWeight: chunkReferences,
    weight: (search) => search.chunks.length
  })
}
