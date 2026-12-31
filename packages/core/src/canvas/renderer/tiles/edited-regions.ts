import { intersectVisualBounds } from '@open-pencil/scene-graph/geometry'

import { tileKeyString, tileWorldBounds, type TileKey, type TileWorldBounds } from './geometry'

/**
 * The actual regions of a tile changed by edits, separate from the current atomic change's
 * hold bounds. A stale tile outside the viewport can outlive that hold across many frames.
 * Contained regions and rectangular unions are combined without including unedited gaps.
 */
export function rememberTileEdit(
  edits: Map<string, TileWorldBounds[]>,
  key: TileKey,
  bounds: TileWorldBounds
): void {
  const area = intersectVisualBounds(tileWorldBounds(key), bounds)
  if (!area) return
  const id = tileKeyString(key)
  const regions = edits.get(id) ?? []
  const contains = (outer: TileWorldBounds, inner: TileWorldBounds) =>
    outer.minX <= inner.minX &&
    outer.minY <= inner.minY &&
    outer.maxX >= inner.maxX &&
    outer.maxY >= inner.maxY
  let combined = area
  for (let i = regions.length - 1; i >= 0; i--) {
    const region = regions[i]
    if (contains(region, combined)) return
    if (contains(combined, region)) {
      regions.splice(i, 1)
      continue
    }
    // Join adjacent or overlapping rectangles if their union is still a rectangle.
    const sameX =
      region.minX === combined.minX &&
      region.maxX === combined.maxX &&
      region.minY <= combined.maxY &&
      region.maxY >= combined.minY
    const sameY =
      region.minY === combined.minY &&
      region.maxY === combined.maxY &&
      region.minX <= combined.maxX &&
      region.maxX >= combined.minX
    if (sameX || sameY) {
      combined = {
        minX: Math.min(region.minX, combined.minX),
        minY: Math.min(region.minY, combined.minY),
        maxX: Math.max(region.maxX, combined.maxX),
        maxY: Math.max(region.maxY, combined.maxY)
      }
      regions.splice(i, 1)
    }
  }
  regions.push(combined)
  edits.set(id, regions)
}
