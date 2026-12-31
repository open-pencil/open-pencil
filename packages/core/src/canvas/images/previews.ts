import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { imageSize } from '@open-pencil/scene-graph/images'

import { ResourceCache } from '#core/cache/resource'

import { decodedImageBytes } from './cache'

export const PREVIEW_EDGES = [128, 256, 512, 1024, 2048, 4096] as const
const GUARD_EDGE = 256
const MAX_PENDING = 64
/** Previews decoding at once; the browser decodes off the main thread. */
const DECODE_CONCURRENCY = 4
const PREVIEW_CACHE_BYTES = 64 * 1024 * 1024
/**
 * Documents with more images, more encoded image bytes, or more decoded image bytes than these
 * draw previews.
 */
const PREVIEW_IMAGE_COUNT = 128
const PREVIEW_IMAGE_BYTES = 32 * 1024 * 1024
/**
 * All images decoded whole with their mipmaps: 64 megapixels. A view costs CanvasKit about four
 * times the pixels of each whole image it draws, and its WebAssembly memory cannot grow past 2 GB.
 */
const PREVIEW_DECODED_BYTES = decodedImageBytes(8192, 8192)

const previewDecisions = new WeakMap<SceneGraph, { count: number; needed: boolean }>()

/** Whether a document has enough image data to draw previews sized to the view rather than whole
 * images. Kept per document and image count, since the renderer asks on every frame. */
export function needsImagePreviews(graph: SceneGraph): boolean {
  const count = graph.images.size
  const known = previewDecisions.get(graph)
  if (known?.count === count) return known.needed
  const needed = count > PREVIEW_IMAGE_COUNT || exceedsImageBudgets(graph.images.values())
  previewDecisions.set(graph, { count, needed })
  return needed
}

function exceedsImageBudgets(images: Iterable<Uint8Array>): boolean {
  let encodedBytes = 0
  let decodedBytes = 0
  for (const data of images) {
    encodedBytes += data.byteLength
    const size = imageSize(data)
    if (size) decodedBytes += decodedImageBytes(size.width, size.height)
    if (encodedBytes > PREVIEW_IMAGE_BYTES || decodedBytes > PREVIEW_DECODED_BYTES) {
      return true
    }
  }
  return false
}

export function previewPixels(node: Pick<SceneNode, 'width' | 'height'>, zoom: number, dpr = 1) {
  return Math.max(node.width, node.height) * zoom * dpr
}

export function previewEdgeForPixels(pixels: number) {
  return PREVIEW_EDGES.find((edge) => edge >= pixels) ?? 4096
}

export function previewEdge(node: Pick<SceneNode, 'width' | 'height'>, zoom: number, dpr = 1) {
  return previewEdgeForPixels(previewPixels(node, zoom, dpr))
}

export interface ImagePreview {
  bytes: Uint8Array<ArrayBuffer>
  originalWidth: number
  originalHeight: number
}

export interface ImagePreviewDecoder {
  decode(source: Uint8Array, edge: number): Promise<ImagePreview>
  destroy(): void
}

/** Visible images with no pixels come first, then sharper visible levels, then the guard area. */
export interface ImagePreviewDemand {
  hash: string
  edge: number
  priority: 0 | 1 | 2
  /** Screen/world area of the visible or guard intersection, used only to order equal priorities. */
  area: number
}

interface PreviewEntry {
  source: Uint8Array
  preview?: ImagePreview
}
interface PreviewJob {
  key: string
  hash: string
  source: Uint8Array
  edge: number
  priority: 0 | 1 | 2
  area: number
  generation: number
}

/** Per-renderer encoded LRU, with demand-ranked and generation-bound asynchronous decoding. */
export class ImagePreviewCache {
  private readonly entries: ResourceCache<string, PreviewEntry>
  /** Demands the current camera/content snapshot still wants, ordered by work priority. */
  private demands: PreviewJob[] = []
  private queue: PreviewJob[] = []
  private readonly active = new Map<string, PreviewJob>()
  private readonly failures = new Set<string>()
  private graph: SceneGraph | null = null
  private signature: string | number | null = null
  private generation = 0
  private decoder: ImagePreviewDecoder | null = null
  private workers = 0
  private disposed = false

  constructor(
    /** Called with the image's hash and the preview's key once one of its previews has decoded. */
    private readonly decoded: (hash: string, key: string) => void,
    maxBytes = PREVIEW_CACHE_BYTES
  ) {
    this.entries = new ResourceCache({
      maxEntries: 256,
      maxWeight: maxBytes,
      weight: (entry) => entry.preview?.bytes.byteLength ?? 1
    })
  }

  get bytes(): number {
    return this.entries.weight
  }
  get overPressure(): boolean {
    return this.entries.weight >= this.entries.capacity * 0.9
  }
  get pending(): number {
    return this.queue.length + this.active.size
  }
  private canDecode(): boolean {
    return !this.disposed && this.decoder !== null
  }
  get enabled(): boolean {
    return this.canDecode()
  }
  get idle(): boolean {
    return this.workers === 0 && this.queue.length === 0
  }

  setDecoder(decoder: ImagePreviewDecoder) {
    this.reset()
    this.decoder?.destroy()
    this.decoder = decoder
  }

  private reset() {
    this.advanceGeneration()
    this.entries.clear()
    this.failures.clear()
    this.demands = []
    this.queue = []
  }

  private advanceGeneration(): number {
    this.generation++
    this.demands = []
    this.queue = []
    return this.generation
  }

  /** Lets go of a document's previews and image bytes, keeping the decoder for the next one. */
  release() {
    this.reset()
    this.graph = null
    this.signature = null
  }

  /**
   * Selects the best level already decoded for this draw. This is deliberately read-only: drawing
   * must not enqueue decode work or start CanvasKit materialization.
   */
  select(
    graph: SceneGraph,
    hash: string,
    edge: number
  ): { key: string; edge: number; preview: ImagePreview } | undefined {
    if (!this.enabled || this.graph !== graph) return undefined
    const source = graph.images.get(hash)
    if (!source) return undefined
    // Keep an available level visible while the requested resolution is decoding. Prefer the
    // requested level, then the nearest resident level rather than always the largest one.
    const candidates = [...PREVIEW_EDGES].sort((a, b) => Math.abs(a - edge) - Math.abs(b - edge))
    for (const candidate of candidates) {
      const key = `${hash}:preview:${candidate}`
      const existing = this.entries.peek(key)
      if (existing && existing.source !== source) this.entries.delete(key)
      const entry = this.entries.get(key)
      if (entry?.preview && entry.source === source)
        return { key, edge: candidate, preview: entry.preview }
    }
    return undefined
  }

  /** The best resident edge for an image, without changing recency or requesting another level. */
  residentEdge(graph: SceneGraph, hash: string): number | undefined {
    if (!this.enabled || this.graph !== graph) return undefined
    const source = graph.images.get(hash)
    if (!source) return undefined
    for (const edge of PREVIEW_EDGES) {
      if (this.entries.peek(`${hash}:preview:${edge}`)?.source === source) return edge
    }
    return undefined
  }

  /**
   * Replaces the current viewport's wants. A new camera/content generation immediately discards
   * queued work and makes results already decoding stale. Only the highest-ranked pending work is
   * retained, so a history of distant viewports cannot fill the queue ahead of the current one.
   */
  requestDemands(
    graph: SceneGraph,
    signature: string | number,
    demands: readonly ImagePreviewDemand[],
    navigating = false
  ): void {
    if (!this.canDecode()) return
    if (this.graph !== graph) {
      this.reset()
      this.graph = graph
      this.signature = signature
    } else if (this.signature !== signature) {
      this.advanceGeneration()
      this.signature = signature
    }

    const merged = new Map<string, PreviewJob>()
    for (const demand of demands) {
      const source = graph.images.get(demand.hash)
      if (!source) continue
      if (demand.priority === 2 && demand.edge > GUARD_EDGE) continue
      const requested = demand.priority === 2 ? Math.min(demand.edge, GUARD_EDGE) : demand.edge
      // A settled visible image can use 4096; moving through the canvas tops out at 2048.
      const edge = navigating && requestIsLargest(requested) ? 2048 : requested
      if (this.entries.has(`${demand.hash}:preview:${edge}`)) continue
      const key = `${demand.hash}:preview:${edge}`
      const existing = merged.get(key)
      if (existing) {
        existing.priority = Math.min(
          existing.priority,
          demand.priority
        ) as ImagePreviewDemand['priority']
        existing.area = Math.max(existing.area, demand.area)
      } else {
        merged.set(key, {
          key,
          hash: demand.hash,
          source,
          edge,
          priority: demand.priority,
          area: demand.area,
          generation: this.generation
        })
      }
    }
    this.demands = [...merged.values()]
      .sort(compareJobs)
      .slice(0, MAX_PENDING)
      .map((job) => ({ ...job, generation: this.generation }))
    this.refreshQueue()
    this.drain()
  }

  private refreshQueue(): void {
    this.queue = this.demands.filter(
      (job) =>
        job.generation === this.generation &&
        !this.active.has(job.key) &&
        !this.failures.has(job.key) &&
        !this.entries.has(job.key)
    )
  }

  private drain() {
    while (this.workers < DECODE_CONCURRENCY && this.queue.length > 0 && this.canDecode()) {
      const job = this.queue.shift()
      if (!job) break
      if (job.generation !== this.generation || this.active.has(job.key)) continue
      this.workers++
      this.active.set(job.key, job)
      void this.work(job)
    }
  }

  private async work(job: PreviewJob) {
    try {
      const decoder = this.decoder
      if (!decoder) return
      let preview: ImagePreview | undefined
      try {
        preview = await decoder.decode(job.source, job.edge)
      } catch (error) {
        if (job.generation === this.generation && !this.disposed)
          console.warn('Image preview decode failed:', error)
      }
      if (this.disposed || job.generation !== this.generation || !this.isWanted(job.key)) return
      if (!preview || !this.entries.set(job.key, { source: job.source, preview })) {
        // Remember failures outside the LRU as well: evicting their tiny failure entry must not
        // turn every later repaint into another decode attempt.
        this.failures.add(job.key)
      }
      if (preview) this.decoded(job.hash, job.key)
    } finally {
      this.active.delete(job.key)
      this.workers--
      this.refreshQueue()
      this.drain()
    }
  }

  private isWanted(key: string): boolean {
    return this.demands.some((job) => job.key === key && job.generation === this.generation)
  }

  /**
   * Returns the first demanded encoded preview whose CanvasKit image is not resident yet, in
   * priority order. The renderer materializes one or more under its frame budget and calls
   * `select` afterward; no decoding starts from a paint method.
   */
  nextReady(
    graph: SceneGraph,
    hasMaterialized: (key: string) => boolean
  ): { hash: string; key: string; edge: number; preview: ImagePreview } | undefined {
    if (!this.enabled || this.graph !== graph) return undefined
    for (const demand of this.demands) {
      if (demand.generation !== this.generation || hasMaterialized(demand.key)) continue
      const entry = this.entries.peek(demand.key)
      if (entry?.preview && entry.source === demand.source)
        return { hash: demand.hash, key: demand.key, edge: demand.edge, preview: entry.preview }
    }
    return undefined
  }

  /** Drops encoded levels no current viewport wants when the cache is under pressure. */
  trimUnwanted(): number {
    const wanted = new Set(this.demands.map((job) => job.key))
    let removed = 0
    this.entries.deleteWhere((_entry, key) => {
      if (wanted.has(key)) return false
      removed++
      return true
    })
    return removed
  }

  destroy() {
    this.disposed = true
    this.reset()
    this.decoder?.destroy()
    this.decoder = null
    this.graph = null
    this.signature = null
  }
}

function requestIsLargest(edge: number): boolean {
  return edge >= 4096
}

function compareJobs(a: PreviewJob, b: PreviewJob): number {
  return (
    a.priority - b.priority || b.area - a.area || a.edge - b.edge || compareText(a.hash, b.hash)
  )
}

function compareText(a: string, b: string): number {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}
