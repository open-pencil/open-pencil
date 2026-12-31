import type { Image as CKImage } from '@open-pencil/canvaskit'
import { intersectVisualBounds } from '@open-pencil/scene-graph/geometry'

import { ResourceCache } from '#core/cache/resource'

import {
  containsBounds,
  rememberTileEdit,
  retireTileEdits,
  type TileEditedRegions
} from './edited-regions'
import {
  TILE_DEVICE_SIZE,
  tileKeysForWorldBounds,
  tileKeyString,
  tileTouches,
  tileWorldBounds,
  type TileKey,
  type TileWorldBounds
} from './geometry'
import {
  deleteTileImages,
  releaseHeldImages,
  revealHeldRegions,
  tileImageBytes,
  transferHeld,
  type HeldTileImage,
  type TileImagePiece
} from './held-image'
import type { RenderedTile } from './render'
import {
  combinedCoverageIsComplete,
  differsBeforeChange,
  isCompleteFallbackBase,
  tileCovers,
  tileHasCoverage,
  tileInView
} from './tile-view'

export interface CachedTile {
  key: TileKey
  /** Null for a tile with nothing in it: it draws as the page colour and holds no texture. */
  image: CKImage | null
  contentGeneration: number
  lastUsed: number
  bytes: number
  /**
   * Whether what lies under the tile changed since it was drawn: it is planned as a missing tile
   * is, but keeps drawing until its replacement lands rather than leave a hole.
   */
  outdated?: boolean
  /**
   * Whether an outdated tile lacks only a sharper copy of an image it already shows, so that it
   * can stand in for its replacement however long that takes. An edit clears it.
   */
  refining?: boolean
  /**
   * What the tile showed before the change it was drawn again for, held while the change is
   * still being drawn elsewhere in the view, so the view shows the change whole or not at all.
   * `missing` when there was no tile here before the change.
   */
  previous?: HeldTileImage
  /** Regions of this image that changed, even if it is kept as a partial stand-in. */
  edits?: TileEditedRegions
  /** The returned view's holes; the image must not draw these world regions. */
  excluded?: readonly TileWorldBounds[]
  /** Disjoint base coverage of the returned view, if it has holes. */
  available?: readonly TileWorldBounds[]
  /** In the previous view, the already revealed pieces of newer images. */
  revealed?: TileImagePiece[]
  /**
   * Whether a frame presented the tile at its own level. A full cache gives up tiles never shown
   * first: overscan, backdrop, and pyramid around views left behind, and the steps a zoom passed,
   * so a view returned to finds what it showed.
   */
  shown?: boolean
}

/**
 * Which tile regions a lookup draws from: `current` those unchanged since drawing or drawn
 * after the change; `previous` retained images from before changes still being drawn; `latest`
 * the newest image of each tile; `unedited` like `current` but allowing refining images.
 * No view draws retired portions of an image.
 */
export type TileView = 'current' | 'previous' | 'latest' | 'unedited'

/** Why tiles are drawn again: what they show changed, or an image they show got sharper. */
export type InvalidationReason = 'change' | 'refinement'

const DEFAULT_MAX_TILE_BYTES = 128 * 1024 * 1024
const MAXIMUM_TILE_CACHE_BYTES = 768 * 1024 * 1024
const TILE_BYTES = TILE_DEVICE_SIZE * TILE_DEVICE_SIZE * 4
/**
 * The budget holds this many viewports' worth of tiles: the visible level with its overscan
 * ring, the level a zoom just left, the pyramid, the backdrop ring, and the page copy, which a
 * settled view costs about three viewports for, and what the views left before it showed, so
 * a view returned to after a few gestures elsewhere finds its tiles.
 */
const TILE_CACHE_VIEWPORTS = 12
/** The share of a device's memory the tiles may hold, on a device that reports its memory. */
const DEVICE_MEMORY_SHARE = 1 / 16

/** What the host knows about the memory the tiles share. */
export interface TileMemory {
  /** The device's memory in bytes, where the host can tell. */
  deviceBytes?: number
  /** The canvas is not on screen: only the tiles it showed last are kept, to show it again. */
  hidden?: boolean
}

/** The bytes of the tiles a viewport of this many device pixels can touch. */
export function viewportTileBytes(widthPx: number, heightPx: number): number {
  return (
    (Math.ceil(widthPx / TILE_DEVICE_SIZE) + 1) *
    (Math.ceil(heightPx / TILE_DEVICE_SIZE) + 1) *
    TILE_BYTES
  )
}

/**
 * The cache's byte budget for a viewport whose tiles weigh `viewportBytes`: as many viewports as
 * the background stages use, within a share of the device's memory where it is known. The
 * visible tiles always fit, or the view could never finish drawing.
 */
export function viewportTileCacheBudget(viewportBytes: number, memory: TileMemory = {}): number {
  if (memory.hidden) return viewportBytes
  const ceiling =
    memory.deviceBytes === undefined
      ? MAXIMUM_TILE_CACHE_BYTES
      : Math.min(MAXIMUM_TILE_CACHE_BYTES, memory.deviceBytes * DEVICE_MEMORY_SHARE)
  const wanted = Math.max(DEFAULT_MAX_TILE_BYTES, viewportBytes * TILE_CACHE_VIEWPORTS)
  return Math.max(viewportBytes, Math.min(ceiling, wanted))
}

/** Levels are compared by zoom distance; a finer level wins a tie, as it stays sharp scaled down. */
function compareLevelDistance(target: number) {
  return (a: number, b: number) =>
    Math.abs(Math.log2(a / target)) - Math.abs(Math.log2(b / target)) || b - a
}

/**
 * A finer level stands in for a missing tile with (ratio)² of its own, so the ratio is capped:
 * past it the lookup would enumerate thousands of keys per tile on every frame of a zoom out.
 * A coarser level always covers a tile with at most four.
 */
const MAX_FINER_FALLBACK_RATIO = 8
/** How many partial levels a hole may layer over the nearest level that covers all of it. */
const MAX_PARTIAL_FALLBACK_LAYERS = 2

/** Tiles evicted at the levels being watched: all of them, and those the running frame used. */
export interface TileEvictions {
  watched: number
  inUse: number
}

export class TileImageCache {
  private readonly entries: ResourceCache<string, CachedTile>
  /** The tiles of each page by level, so fallback lookups and the pyramid walk only what exists. */
  private readonly entriesByLevel = new Map<string, Map<number, Map<string, CachedTile>>>()
  private clock = 0
  /** The clock when the current frame began: tiles used since belong to it. */
  private frameStart = 0
  /** Levels whose evictions the controller counts: those its current plan still needs. */
  private watchedLevels: ReadonlySet<number> = new Set()
  private watchedEvictions: TileEvictions = { watched: 0, inUse: 0 }
  /** The tiles holding the image they showed before a change that is still being drawn. */
  private readonly held = new Set<string>()
  /** Actual edited regions of each stale tile, kept until its old image can no longer be shown. */
  private readonly edited = new Set<string>()
  /** Where each page changed since the view last showed every change whole. */
  private readonly changed = new Map<string, TileWorldBounds>()
  /**
   * Whether a frame showed every change whole since the last change began: the next change then
   * starts from the page with those changes, and what tiles held from before them goes.
   */
  private changesShown = false

  constructor(maxBytes = DEFAULT_MAX_TILE_BYTES) {
    this.entries = new ResourceCache({
      maxWeight: maxBytes,
      // An empty tile weighs one byte: the cache refuses weightless entries.
      weight: (entry) => Math.max(1, entry.bytes),
      dispose: (entry, _id, reason) => {
        if (reason === 'evict' && this.watchedLevels.has(entry.key.level)) {
          this.watchedEvictions.watched++
          if (entry.lastUsed > this.frameStart) this.watchedEvictions.inUse++
        }
        this.forgetLevelEntry(entry)
        this.edited.delete(tileKeyString(entry.key))
        deleteTileImages(entry)
        if (entry.previous) this.held.delete(tileKeyString(entry.key))
      }
    })
  }

  /** The byte budget; tiles past it are evicted least recently used first. */
  budget(): number {
    return this.entries.capacity
  }

  setBudget(bytes: number): void {
    if (bytes !== this.entries.capacity) this.entries.resize(bytes)
  }

  /** Counts evictions of tiles at `levels` from now on. */
  watchLevels(levels: ReadonlySet<number>): void {
    this.watchedLevels = levels
  }

  /** Evictions of watched levels since the last call. */
  takeWatchedEvictions(): TileEvictions {
    const evictions = this.watchedEvictions
    this.watchedEvictions = { watched: 0, inUse: 0 }
    return evictions
  }

  /** Starts a frame: the tiles it looks up from now on are its own, which `makeRoom` keeps. */
  beginFrame(): void {
    this.frameStart = this.clock
  }

  /** Marks the tile at `key` as presented at its own level. */
  markShown(key: TileKey): void {
    const entry = this.entries.peek(tileKeyString(key))
    if (entry) entry.shown = true
  }

  /**
   * Frees `bytes` for a tile about to be installed as `id`, least recently used first, from the
   * tiles no frame presented, outside the watched levels and unused by the current frame. Past
   * those, the cache's own order evicts the rest, views shown before included.
   */
  private makeRoom(id: string, bytes: number): void {
    let excess = this.entries.weight + bytes - this.entries.capacity
    if (excess <= 0) return
    const victims: string[] = []
    for (const [candidateId, entry] of this.entries.leastRecentFirst()) {
      if (excess <= 0) break
      if (
        entry.shown ||
        candidateId === id ||
        entry.lastUsed > this.frameStart ||
        this.watchedLevels.has(entry.key.level)
      ) {
        continue
      }
      victims.push(candidateId)
      excess -= Math.max(1, entry.bytes)
    }
    for (const victim of victims) this.entries.delete(victim)
  }

  private rememberLevelEntry(id: string, entry: CachedTile): void {
    const levels =
      this.entriesByLevel.get(entry.key.pageId) ?? new Map<number, Map<string, CachedTile>>()
    const tiles = levels.get(entry.key.level) ?? new Map<string, CachedTile>()
    tiles.set(id, entry)
    levels.set(entry.key.level, tiles)
    this.entriesByLevel.set(entry.key.pageId, levels)
  }

  private forgetLevelEntry(entry: CachedTile): void {
    const levels = this.entriesByLevel.get(entry.key.pageId)
    const tiles = levels?.get(entry.key.level)
    if (!levels || !tiles) return
    tiles.delete(tileKeyString(entry.key))
    if (tiles.size === 0) levels.delete(entry.key.level)
    if (levels.size === 0) this.entriesByLevel.delete(entry.key.pageId)
  }

  /**
   * Marks every tile of `level` as used now, so it is evicted after everything else: the page
   * copy and the last complete level are the stand-ins of last resort, and a zoom that renders
   * through the budget must not lose them to tiles it will discard at the next step.
   */
  touchLevel(pageId: string, level: number): void {
    const tiles = this.entriesByLevel.get(pageId)?.get(level)
    if (!tiles) return
    for (const id of tiles.keys()) {
      const entry = this.entries.get(id)
      if (entry) entry.lastUsed = ++this.clock
    }
  }

  /** The cached tiles of one level of a page, in no particular order. */
  tilesAtLevel(pageId: string, level: number): Iterable<CachedTile> {
    return this.entriesByLevel.get(pageId)?.get(level)?.values() ?? []
  }

  cachedLevels(pageId: string): number[] {
    return [...(this.entriesByLevel.get(pageId)?.keys() ?? [])]
  }

  /** The levels `findFallback` may draw from for a page shown at `level`, nearest first. */
  fallbackLevels(pageId: string, level: number): number[] {
    return [...(this.entriesByLevel.get(pageId)?.keys() ?? [])]
      .filter((candidate) => candidate < level || candidate / level <= MAX_FINER_FALLBACK_RATIO)
      .filter((candidate) => candidate !== level)
      .sort(compareLevelDistance(level))
  }

  /**
   * Cached tiles of other levels that stand in for `key`'s missing tile, scaled, in drawing
   * order: the nearest level that covers all of the area alone or with the nearer partial
   * levels first, then those partial levels over it, nearest last, so the sharpest content ends on top and the complete level fills
   * whatever the partial ones miss. The area is the tile's overlap with `content`, the page's
   * bounds, so the page copy counts as complete under a tile that reaches past the page; a tile
   * off the page keeps its own area. The search passes over partial levels beyond the layered ones until it finds a complete one, so
   * a hole shows the page copy rather than the page colour. Null when no level has a tile there.
   */
  findFallback(
    key: TileKey,
    levels: number[],
    content: TileWorldBounds | null = null,
    view: TileView = 'latest'
  ): CachedTile[] | null {
    return this.fallbackCoverage(key, levels, content, view)?.tiles ?? null
  }

  /**
   * `findFallback`'s tiles as `view` draws them, and whether a level covers the whole area; a
   * partial cover leaves the page colour where its tiles are missing.
   */
  fallbackCoverage(
    key: TileKey,
    levels: number[],
    content: TileWorldBounds | null = null,
    view: TileView = 'latest'
  ): { tiles: CachedTile[]; complete: boolean; beforeChange: boolean } | null {
    const bounds = tileWorldBounds(key)
    const area = content ? (intersectVisualBounds(bounds, content) ?? bounds) : bounds
    const inset = {
      minX: area.minX + 1e-6,
      minY: area.minY + 1e-6,
      maxX: area.maxX - 1e-6,
      maxY: area.maxY - 1e-6
    }
    const partial: CachedTile[][] = []
    let base: CachedTile[] | null = null
    let beforeChange = false
    for (const level of levels) {
      const tiles: CachedTile[] = []
      let complete = true
      for (const candidate of tileKeysForWorldBounds(key.pageId, level, inset)) {
        const cached = this.get(candidate)
        const tile = cached && tileInView(cached, view)
        if (!tile || !tileHasCoverage(tile, area)) {
          complete = false
          continue
        }
        tiles.push(tile)
        if (!tileCovers(tile, area)) complete = false
        if (differsBeforeChange(tile, area)) beforeChange = true
      }
      if (tiles.length === 0) continue
      if (isCompleteFallbackBase(complete, tiles, partial, area)) {
        base = tiles
        break
      }
      if (partial.length < MAX_PARTIAL_FALLBACK_LAYERS) partial.push(tiles)
    }
    if (!base && partial.length === 0) return null
    const tiles = [...(base ?? []), ...partial.reverse().flat()]
    // Clipped images can fill one another's holes at different levels.
    const complete = base !== null || combinedCoverageIsComplete(tiles, area)
    return { tiles, complete, beforeChange }
  }

  get(key: TileKey): CachedTile | null {
    const id = tileKeyString(key)
    const entry = this.entries.get(id)
    if (!entry) return null
    entry.lastUsed = ++this.clock
    return entry
  }

  getIfPresent(key: TileKey): CachedTile | null {
    return this.entries.peek(tileKeyString(key)) ?? null
  }

  /**
   * Caches a rendered tile. One that replaces an outdated tile holds what that tile showed, or
   * what it held itself, until `releaseHeld`, so the view can go on showing the page from before
   * the change until all of it is drawn.
   */
  install(tile: RenderedTile, contentGeneration: number): CachedTile | null {
    const id = tileKeyString(tile.key)
    const replaced = this.entries.peek(id)
    const previous =
      replaced && differsBeforeChange(replaced)
        ? (replaced.previous ?? { image: replaced.image, edits: replaced.edits })
        : this.firstDrawnInChange(tile.key, replaced)
    const entry: CachedTile = {
      key: tile.key,
      image: tile.image,
      contentGeneration,
      lastUsed: ++this.clock,
      bytes: 0
    }
    if (previous) entry.previous = previous
    entry.bytes = tileImageBytes(entry)
    // A tile drawn again where a frame showed it keeps its place among the shown ones.
    if (replaced?.shown) entry.shown = true
    if (Math.max(1, entry.bytes) > this.entries.capacity) {
      entry.image?.delete()
      return null
    }
    this.makeRoom(id, Math.max(1, entry.bytes) - (replaced ? Math.max(1, replaced.bytes) : 0))
    // The replaced tile hands its held image on, so disposing of it must not delete that image.
    if (replaced && previous) {
      transferHeld(replaced, previous)
      this.held.delete(id)
    }
    if (!this.entries.set(id, entry)) {
      deleteTileImages(entry)
      return null
    }
    if (previous) this.held.add(id)
    this.rememberLevelEntry(id, entry)
    return entry
  }

  /**
   * What a tile drawn for the first time inside a change still being drawn showed before it: it
   * was missing, so the view of the page from before the change draws another level there, as for
   * any missing tile, rather than the change or a hole.
   */
  private firstDrawnInChange(
    key: TileKey,
    replaced: CachedTile | undefined
  ): CachedTile['previous'] {
    const changed = this.changed.get(key.pageId)
    if (replaced || !changed) return undefined
    return intersectVisualBounds(tileWorldBounds(key), changed)
      ? { image: null, missing: true }
      : undefined
  }

  /** Whether any tile still holds what it showed before a change. */
  holdsPrevious(): boolean {
    return this.held.size > 0
  }

  /**
   * Lets go of the images held by tiles wholly inside `shown`, or all of them without it.
   * Once a visible area shows an edit whole, retire its shown portions at every level, or the
   * next zoom could undo the edit on screen. Keep other coverage, including held images for
   * unshown edits and images awaiting only a sharper copy.
   */
  releaseHeld(shown?: TileWorldBounds, complete = true): void {
    if (shown && !complete) return
    if (shown) {
      this.changesShown = true
      this.retireShownEdits(shown)
    }
    for (const id of this.held) {
      const entry = this.entries.peek(id)
      if (!entry?.previous) {
        this.held.delete(id)
        continue
      }
      if (!shown || this.heldEditShown(entry, shown)) this.dropHeld(id, entry)
    }
    if (this.held.size === 0) this.changed.clear()
  }

  private heldEditShown(entry: CachedTile, shown: TileWorldBounds): boolean {
    const edits = entry.previous?.edits
    const retired = edits ? retireTileEdits(edits, shown) : []
    if (edits?.pending.length) {
      if (retired.length) {
        revealHeldRegions(entry, retired)
        this.entries.set(tileKeyString(entry.key), entry)
      }
      return false
    }
    return Boolean(edits?.retired.length) || containsBounds(shown, tileWorldBounds(entry.key))
  }

  private dropHeld(id: string, entry: CachedTile): void {
    // An image with no remaining coverage had to stay only while it owned held pieces.
    if (entry.edits?.available.length === 0) {
      this.entries.delete(id)
      return
    }
    releaseHeldImages(entry)
    this.entries.set(id, entry)
    this.held.delete(id)
  }

  private retireShownEdits(shown: TileWorldBounds): void {
    for (const id of this.edited) {
      const entry = this.entries.peek(id)
      if (!entry?.edits) {
        this.edited.delete(id)
        continue
      }
      if (!retireTileEdits(entry.edits, shown).length) continue
      if (entry.edits.pending.length === 0) this.edited.delete(id)
      // A fully excluded image is useless; a partially excluded one still fills other levels.
      if (entry.edits.available.length === 0) {
        // Its previous image may still hold a region the frame has not presented.
        if (!entry.previous) this.entries.delete(id)
      }
    }
  }

  private startAfterShownChange(): void {
    this.changesShown = false
    for (const id of this.held) {
      const entry = this.entries.peek(id)
      if (entry?.previous && !entry.previous.edits?.pending.length) this.dropHeld(id, entry)
    }
    if (this.held.size === 0) this.changed.clear()
  }

  markStale(contentGeneration: number): void {
    for (const entry of this.entries.values()) {
      if (entry.contentGeneration >= contentGeneration)
        entry.contentGeneration = contentGeneration - 1
    }
  }

  /**
   * Marks the page's tiles under `bounds` outdated and the rest current. An outdated tile is
   * rendered again as urgently as a missing one, but keeps drawing until its replacement lands;
   * dropping it would show the page's background there meanwhile, a flicker where a large layer
   * changes, such as a spec whose text starts or stops being edited.
   */
  invalidateBounds(
    pageId: string,
    bounds: TileWorldBounds,
    contentGeneration: number,
    reason: InvalidationReason = 'change'
  ): number {
    if (this.changesShown) this.startAfterShownChange()
    const changed = this.changed.get(pageId)
    this.changed.set(
      pageId,
      changed
        ? {
            minX: Math.min(changed.minX, bounds.minX),
            minY: Math.min(changed.minY, bounds.minY),
            maxX: Math.max(changed.maxX, bounds.maxX),
            maxY: Math.max(changed.maxY, bounds.maxY)
          }
        : bounds
    )
    let invalidated = 0
    for (const entry of this.entries.values()) {
      if (entry.key.pageId !== pageId) continue
      if (!tileTouches(entry.key, bounds)) {
        if (!entry.outdated) entry.contentGeneration = contentGeneration
        continue
      }
      if (reason === 'change') {
        entry.edits = rememberTileEdit(entry.edits, entry.key, bounds)
        if (entry.edits?.pending.length) this.edited.add(tileKeyString(entry.key))
        if (entry.previous) {
          entry.previous.edits = rememberTileEdit(entry.previous.edits, entry.key, bounds, true)
        }
      }
      entry.contentGeneration = contentGeneration - 1
      entry.refining = reason === 'refinement' && (!entry.outdated || entry.refining === true)
      entry.outdated = true
      invalidated++
    }
    return invalidated
  }

  /** Marks every tile current but the outdated ones, which stay due until replaced. */
  advanceGeneration(contentGeneration: number): void {
    for (const entry of this.entries.values()) {
      entry.contentGeneration = entry.outdated ? contentGeneration - 1 : contentGeneration
    }
  }

  clear(): void {
    this.changesShown = false
    this.changed.clear()
    this.edited.clear()
    this.entries.clear()
  }

  size(): number {
    return this.entries.size
  }

  byteSize(): number {
    return this.entries.weight
  }
}
