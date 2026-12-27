import type { Canvas, FilterMode } from '@open-pencil/canvaskit'

import type { SkiaRenderer } from '#core/canvas/renderer/skia'

import {
  differsBeforeChange,
  tileInView,
  type CachedTile,
  type TileImageCache,
  type TileView
} from './cache'
import { TILE_DEVICE_SIZE, type TileKey, tileWorldBounds, type TileWorldBounds } from './geometry'

export interface VisiblePresentation {
  exact: Array<{ key: TileKey; tile: CachedTile }>
  fallback: Array<{ key: TileKey; tiles: CachedTile[] }>
  uncovered: number
  uncoveredContent: number
  /**
   * Visible areas over the page's content that the view leaves unfinished: uncovered, or covered
   * only in part by the levels that stand in for them.
   */
  incompleteContent: number
  /** Whether the view draws any tile from before a change that is still being drawn. */
  beforeChange: boolean
}

function overContent(key: TileKey, content: TileWorldBounds | null): boolean {
  const bounds = tileWorldBounds(key)
  return (
    content !== null &&
    bounds.minX < content.maxX &&
    bounds.maxX > content.minX &&
    bounds.minY < content.maxY &&
    bounds.maxY > content.minY
  )
}

/**
 * Sorts the visible tiles, as `view` draws them, into those the cache has at the level, those
 * another level stands in for, and areas no level covers, counting the uncovered ones and the
 * unfinished ones that lie over the page's content.
 */
export function resolveVisible(
  cache: TileImageCache,
  visible: Array<{ key: TileKey; tile: CachedTile | null }>,
  pageId: string,
  level: number,
  content: TileWorldBounds | null,
  view: TileView = 'latest'
): VisiblePresentation {
  const presentation: VisiblePresentation = {
    exact: [],
    fallback: [],
    uncovered: 0,
    uncoveredContent: 0,
    incompleteContent: 0,
    beforeChange: false
  }
  let levels: number[] | undefined
  for (const { key, tile: cached } of visible) {
    const tile = cached && tileInView(cached, view)
    if (tile) {
      presentation.exact.push({ key, tile })
      if (differsBeforeChange(tile)) presentation.beforeChange = true
      continue
    }
    levels ??= cache.fallbackLevels(pageId, level)
    const coverage = cache.fallbackCoverage(key, levels, content, view)
    if (coverage) {
      presentation.fallback.push({ key, tiles: coverage.tiles })
      if (coverage.beforeChange) presentation.beforeChange = true
      if (!coverage.complete && overContent(key, content)) presentation.incompleteContent++
      continue
    }
    presentation.uncovered++
    if (overContent(key, content)) {
      presentation.uncoveredContent++
      presentation.incompleteContent++
    }
  }
  return presentation
}

/** Draws tiles in world space; the canvas already carries the viewport transform. */
export function drawPresentation(
  renderer: SkiaRenderer,
  canvas: Canvas,
  presentation: VisiblePresentation
): void {
  const paint = renderer.opacityPaint
  paint.setAlphaf(1)
  paint.setBlendMode(renderer.ck.BlendMode.Src)
  const source = renderer.ck.LTRBRect(0, 0, TILE_DEVICE_SIZE, TILE_DEVICE_SIZE)
  const drawTile = (tile: CachedTile, filter: FilterMode) => {
    if (!tile.image) return
    const bounds = tileWorldBounds(tile.key)
    canvas.drawImageRectOptions(
      tile.image,
      source,
      renderer.ck.LTRBRect(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY),
      filter,
      renderer.ck.MipmapMode.None,
      paint
    )
  }
  try {
    for (const { tiles, key } of presentation.fallback) {
      const bounds = tileWorldBounds(key)
      canvas.save()
      canvas.clipRect(
        renderer.ck.LTRBRect(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY),
        renderer.ck.ClipOp.Intersect,
        false
      )
      for (const tile of tiles) drawTile(tile, renderer.ck.FilterMode.Linear)
      canvas.restore()
    }
    // An exact tile sits texel on pixel; nearest sampling copies it, so float noise in the
    // viewport can never shift a value at a seam.
    for (const { tile } of presentation.exact) drawTile(tile, renderer.ck.FilterMode.Nearest)
  } finally {
    paint.setBlendMode(renderer.ck.BlendMode.SrcOver)
  }
}
