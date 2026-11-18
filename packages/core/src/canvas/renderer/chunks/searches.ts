import type { RenderChunk } from './build'

export interface ChunkSearch {
  chunks: readonly RenderChunk[]
  backdropReach: number
}

export interface ChunkSearchLimits {
  searches: number
  chunkReferences: number
}

// Up to 8 MB of chunk references on a 64-bit engine, half that under pointer compression.
const DEFAULT_LIMITS: ChunkSearchLimits = { searches: 4096, chunkReferences: 1 << 20 }

export class RememberedChunkSearches {
  private readonly searches = new Map<string, ChunkSearch>()
  private references = 0

  constructor(private readonly limits: ChunkSearchLimits = DEFAULT_LIMITS) {}

  get(id: string): ChunkSearch | undefined {
    return this.searches.get(id)
  }

  remember(id: string, search: ChunkSearch): void {
    const added = search.chunks.length
    if (added > this.limits.chunkReferences) {
      return
    }
    if (
      this.searches.size >= this.limits.searches ||
      this.references + added > this.limits.chunkReferences
    ) {
      this.clear()
    }
    this.searches.set(id, search)
    this.references += added
  }

  clear(): void {
    this.searches.clear()
    this.references = 0
  }
}
