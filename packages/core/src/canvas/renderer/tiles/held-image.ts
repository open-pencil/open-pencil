import type { Image as CKImage } from '@open-pencil/canvaskit'

import type { CachedTile } from './cache'
import {
  includeRegion,
  intersectRegions,
  subtractRegions,
  type TileEditedRegions
} from './edited-regions'
import { tileWorldBounds, type TileWorldBounds } from './geometry'

/** Current image, prior base, and at most two other distinct revealed images. */
const MAX_HELD_TILE_IMAGES = 4

export interface TileImagePiece {
  image: CKImage | null
  regions: TileWorldBounds[]
}

export interface HeldTileImage {
  image: CKImage | null
  missing?: boolean
  edits?: TileEditedRegions
  /** Previously shown regions, with the images that actually showed them. */
  revealed?: TileImagePiece[]
}

function imageBytes(image: CKImage | null): number {
  return image ? image.width() * image.height() * 4 : 0
}

function images(tile: CachedTile): Set<CKImage> {
  const owned = new Set<CKImage>()
  if (tile.image) owned.add(tile.image)
  if (tile.previous?.image) owned.add(tile.previous.image)
  for (const piece of tile.previous?.revealed ?? []) if (piece.image) owned.add(piece.image)
  return owned
}

export function tileImageBytes(tile: CachedTile): number {
  if (!tile.previous) return imageBytes(tile.image)
  let bytes = 0
  for (const image of images(tile)) bytes += imageBytes(image)
  return bytes
}

/** How much cache weight belongs to history rather than the current render. */
export function heldImageWeight(tile: CachedTile): number {
  return Math.max(1, tile.bytes) - Math.max(1, imageBytes(tile.image))
}

/**
 * Give up costly historical textures, but retain the fact that their previous view is
 * missing. Current pixels outside pending edits remain valid previous-view coverage.
 * The caller owns and disposes the old textures.
 */
export function abandonHeldImages(tile: CachedTile): boolean {
  const previous = tile.previous
  if (!previous || heldImageWeight(tile) === 0) return false
  const revealed = previous.revealed?.flatMap((piece) => piece.regions) ?? []
  const available = previous.missing
    ? revealed
    : (previous.edits?.available ?? [tileWorldBounds(tile.key)]).concat(revealed)
  const stable: TileWorldBounds[] = []
  if (previous.edits) {
    for (const area of subtractRegions(currentRegions(tile), previous.edits.pending)) {
      for (const region of intersectRegions(available, area)) includeRegion(stable, region)
    }
  }
  tile.previous = {
    image: null,
    missing: true,
    edits: previous.edits,
    revealed: stable.length ? [{ image: tile.image, regions: stable }] : undefined
  }
  tile.bytes = tileImageBytes(tile)
  return true
}

/** Sizes a new cache entry, dropping costly history if retaining it would exceed either bound. */
export function limitHeldImages(tile: CachedTile, capacity: number): boolean {
  tile.bytes = tileImageBytes(tile)
  if (
    !tile.previous ||
    (Math.max(1, tile.bytes) <= capacity && images(tile).size <= MAX_HELD_TILE_IMAGES)
  )
    return false
  return abandonHeldImages(tile)
}

export function deleteTileImages(tile: CachedTile): void {
  for (const image of images(tile)) image.delete()
}

function releaseUnused(tile: CachedTile, before: Set<CKImage>): void {
  const retained = images(tile)
  for (const image of before) if (!retained.has(image)) image.delete()
  tile.bytes = tileImageBytes(tile)
}

/** Transfers ownership of every held piece without disposing an image that piece still draws. */
export function transferHeld(replaced: CachedTile, previous: HeldTileImage): void {
  if (
    replaced.image === previous.image ||
    previous.revealed?.some((piece) => piece.image === replaced.image)
  )
    replaced.image = null
  replaced.previous = undefined
}

/** Abandon an installed entry's history, disposing only images it no longer owns. */
export function abandonCachedHistory(tile: CachedTile): void {
  const before = images(tile)
  if (abandonHeldImages(tile)) releaseUnused(tile, before)
}

export function releaseHeldImages(tile: CachedTile): void {
  const before = images(tile)
  tile.previous = undefined
  releaseUnused(tile, before)
}

/** Coverage known to be current in this image, including a refinement's stand-in. */
function currentRegions(tile: CachedTile): TileWorldBounds[] {
  if (tile.edits) return subtractRegions(tile.edits.available, tile.edits.pending)
  return tile.outdated && !tile.refining ? [] : [tileWorldBounds(tile.key)]
}

/** Composes the prior view only from regions already presented and those still held. */
export function revealHeldRegions(tile: CachedTile, shown: TileWorldBounds[]): void {
  const previous = tile.previous
  if (!previous || shown.length === 0) return
  const before = images(tile)
  const current = currentRegions(tile)
  // A revealed pixel outside every still-pending edit is unchanged in a current image.
  // Reuse that image instead of retaining one texture for every earlier strip shown.
  const stable = previous.edits ? subtractRegions(current, previous.edits.pending) : []
  const regions: TileWorldBounds[] = []
  const pieces: TileImagePiece[] = []
  for (const piece of previous.revealed ?? []) {
    const remaining = subtractRegions(piece.regions, shown)
    if (piece.image === tile.image) {
      for (const region of remaining) includeRegion(regions, region)
      continue
    }
    const equivalent = remaining.flatMap((region) => intersectRegions(stable, region))
    for (const region of equivalent) includeRegion(regions, region)
    const retained = subtractRegions(remaining, equivalent)
    if (retained.length) pieces.push({ image: piece.image, regions: retained })
  }
  for (const area of shown) {
    for (const region of intersectRegions(current, area)) includeRegion(regions, region)
  }
  if (regions.length) pieces.push({ image: tile.image, regions })
  previous.revealed = pieces
  releaseUnused(tile, before)
}
