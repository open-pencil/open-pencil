import { intersectVisualBounds } from '@open-pencil/scene-graph/geometry'

import { tileWorldBounds, type TileKey, type TileWorldBounds } from './geometry'

/** What changed since an image was drawn, and the edited parts it can no longer show. */
export interface TileEditedRegions {
  pending: TileWorldBounds[]
  retired: TileWorldBounds[]
}

export function containsBounds(outer: TileWorldBounds, inner: TileWorldBounds): boolean {
  return (
    outer.minX <= inner.minX &&
    outer.minY <= inner.minY &&
    outer.maxX >= inner.maxX &&
    outer.maxY >= inner.maxY
  )
}

/** Subtract a rectangle without including any untouched gaps. */
export function subtractBounds(area: TileWorldBounds, cut: TileWorldBounds): TileWorldBounds[] {
  const overlap = intersectVisualBounds(area, cut)
  if (!overlap) return [area]
  const parts: TileWorldBounds[] = []
  if (area.minY < overlap.minY) parts.push({ ...area, maxY: overlap.minY })
  if (overlap.maxY < area.maxY) parts.push({ ...area, minY: overlap.maxY })
  const middle = { ...area, minY: overlap.minY, maxY: overlap.maxY }
  if (area.minX < overlap.minX) parts.push({ ...middle, maxX: overlap.minX })
  if (overlap.maxX < area.maxX) parts.push({ ...middle, minX: overlap.maxX })
  return parts
}

export function subtractRegions(
  areas: TileWorldBounds[],
  cuts: readonly TileWorldBounds[]
): TileWorldBounds[] {
  for (const cut of cuts) {
    areas = areas.flatMap((area) => subtractBounds(area, cut))
    if (areas.length === 0) break
  }
  return areas
}

/** Combine contained regions and unions that are still rectangles. */
function includeRegion(regions: TileWorldBounds[], area: TileWorldBounds): void {
  let combined = area
  for (let i = regions.length - 1; i >= 0; i--) {
    const region = regions[i]
    if (containsBounds(region, combined)) return
    if (containsBounds(combined, region)) {
      regions.splice(i, 1)
      continue
    }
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
}

export function rememberTileEdit(
  edits: TileEditedRegions | undefined,
  key: TileKey,
  bounds: TileWorldBounds,
  includeRetired = false
): TileEditedRegions | undefined {
  const area = intersectVisualBounds(tileWorldBounds(key), bounds)
  if (!area) return edits
  const regions = edits ?? { pending: [], retired: [] }
  const parts = includeRetired ? [area] : subtractRegions([area], regions.retired)
  for (const part of parts) includeRegion(regions.pending, part)
  return regions
}

/** Only the portions actually presented can no longer draw from this old image. */
export function retireTileEdits(
  edits: TileEditedRegions,
  shown: TileWorldBounds
): TileWorldBounds[] {
  const retired: TileWorldBounds[] = []
  const remaining: TileWorldBounds[] = []
  for (const region of edits.pending) {
    const overlap = intersectVisualBounds(region, shown)
    if (!overlap) {
      remaining.push(region)
      continue
    }
    retired.push(overlap)
    includeRegion(edits.retired, overlap)
    for (const part of subtractBounds(region, overlap)) remaining.push(part)
  }
  edits.pending = remaining
  return retired
}
