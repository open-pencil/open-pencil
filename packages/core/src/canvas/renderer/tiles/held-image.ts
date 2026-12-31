import type { Image as CKImage } from '@open-pencil/canvaskit'

import type { CachedTile } from './cache'
import { intersectRegions, subtractRegions, type TileEditedRegions } from './edited-regions'
import type { TileWorldBounds } from './geometry'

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

export function releaseHeldImages(tile: CachedTile): void {
  const before = images(tile)
  tile.previous = undefined
  releaseUnused(tile, before)
}

/** Composes the prior view only from regions already presented and those still held. */
export function revealHeldRegions(tile: CachedTile, shown: TileWorldBounds[]): void {
  const previous = tile.previous
  if (!previous || shown.length === 0) return
  const before = images(tile)
  const pieces = (previous.revealed ?? [])
    .map((piece) => ({
      image: piece.image,
      regions: subtractRegions(piece.regions, shown)
    }))
    .filter((piece) => piece.regions.length > 0)
  if (!tile.outdated || tile.edits || tile.refining) {
    const edits = tile.edits
    const available = edits
      ? subtractRegions(
          shown.flatMap((area) => intersectRegions(edits.available, area)),
          edits.pending
        )
      : shown
    if (available.length) {
      const existing = pieces.find((piece) => piece.image === tile.image)
      if (existing) existing.regions = existing.regions.concat(available)
      else pieces.push({ image: tile.image, regions: available })
    }
  }
  previous.revealed = pieces
  releaseUnused(tile, before)
}
