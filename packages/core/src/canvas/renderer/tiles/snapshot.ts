import type { Canvas, Paint } from '@open-pencil/canvaskit'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { intersectVisualBounds } from '@open-pencil/scene-graph/geometry'

import type { RenderChunkIndex } from '#core/canvas/renderer/chunks'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { fontManager } from '#core/text/font/manager'
import { fontResolver } from '#core/text/resolver'

import type { CachedTile, TileImageCache } from './cache'
import {
  TILE_DEVICE_SIZE,
  tileCountForWorldBounds,
  tileKeysForWorldBounds,
  tileWorldBounds,
  type TileWorldBounds
} from './geometry'

export interface ReadyPageTiles {
  index: RenderChunkIndex
  cache: TileImageCache
  pageId: string
}

export interface CachedPage {
  area: TileWorldBounds
  tiles: readonly CachedTile[]
}

function imagePreviewsUnsettled(renderer: SkiaRenderer): boolean {
  const { previews, encodedPreviewKeys, decodedPreviewHashes } = renderer.images
  return !previews.idle || encodedPreviewKeys.size > 0 || decodedPreviewHashes.size > 0
}

function fontsUnsettled(renderer: SkiaRenderer, graph: SceneGraph): boolean {
  return !renderer.fontsLoaded || fontResolver.isLoading() || fontManager.hasBlockedNodes(graph)
}

export function awaitsRedraw(renderer: SkiaRenderer, graph: SceneGraph): boolean {
  return imagePreviewsUnsettled(renderer) || fontsUnsettled(renderer, graph)
}

const MAX_TILES_WALKED_PER_LEVEL = 4096

function levelTiles(
  cache: TileImageCache,
  pageId: string,
  level: number,
  area: TileWorldBounds,
  contentGeneration: number
): CachedTile[] | null {
  if (tileCountForWorldBounds(level, area) > MAX_TILES_WALKED_PER_LEVEL) {
    return null
  }
  const tiles: CachedTile[] = []
  for (const key of tileKeysForWorldBounds(pageId, level, area)) {
    const tile = cache.getIfPresent(key)
    if (tile?.contentGeneration !== contentGeneration) {
      return null
    }
    tiles.push(tile)
  }
  return tiles
}

function levelsFewestSharpTilesFirst(levels: number[], scale: number): number[] {
  const sharpCoarsestFirst = levels.filter((level) => level >= scale).sort((a, b) => a - b)
  const blurryFinestFirst = levels.filter((level) => level < scale).sort((a, b) => b - a)
  return [...sharpCoarsestFirst, ...blurryFinestFirst]
}

function sharpestCompleteLevelTiles(
  cache: TileImageCache,
  pageId: string,
  area: TileWorldBounds,
  contentGeneration: number,
  scale: number
): CachedTile[] | null {
  for (const level of levelsFewestSharpTilesFirst(cache.cachedLevels(pageId), scale)) {
    const tiles = levelTiles(cache, pageId, level, area, contentGeneration)
    if (tiles) {
      return tiles
    }
  }
  return null
}

export function someLevelHoldsPage(
  { index, cache, pageId }: ReadyPageTiles,
  contentGeneration: number
): boolean {
  const content = index.bounds()
  return (
    !content ||
    cache
      .cachedLevels(pageId)
      .some((level) => levelTiles(cache, pageId, level, content, contentGeneration) !== null)
  )
}

export function cachedPage(
  { index, cache, pageId }: ReadyPageTiles,
  bounds: TileWorldBounds,
  contentGeneration: number,
  scale: number
): CachedPage | null {
  const content = index.bounds()
  const area = content ? intersectVisualBounds(bounds, content) : null
  if (!area) {
    return { area: bounds, tiles: [] }
  }
  const tiles = sharpestCompleteLevelTiles(cache, pageId, area, contentGeneration, scale)
  return tiles ? { area, tiles } : null
}

// Not drawImageRectOptions: Skia skips mipmaps for the strict source rect CanvasKit draws it with.
function drawTileShrunk(
  renderer: SkiaRenderer,
  canvas: Canvas,
  paint: Paint,
  tile: CachedTile
): void {
  if (!tile.image) {
    return
  }
  const { ck } = renderer
  const bounds = tileWorldBounds(tile.key)
  const pixelSize = (bounds.maxX - bounds.minX) / TILE_DEVICE_SIZE
  const shader = tile.image.makeShaderOptions(
    ck.TileMode.Clamp,
    ck.TileMode.Clamp,
    ck.FilterMode.Linear,
    ck.MipmapMode.Linear,
    ck.Matrix.multiply(
      ck.Matrix.translated(bounds.minX, bounds.minY),
      ck.Matrix.scaled(pixelSize, pixelSize)
    )
  )
  try {
    paint.setShader(shader)
    canvas.drawRect(ck.LTRBRect(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY), paint)
  } finally {
    paint.setShader(null)
    shader.delete()
  }
}

export function drawCachedPageInWorldSpace(
  renderer: SkiaRenderer,
  canvas: Canvas,
  { area: clip, tiles }: CachedPage
): void {
  const { ck } = renderer
  const paint = new ck.Paint()
  paint.setAntiAlias(false)
  canvas.save()
  try {
    canvas.clipRect(
      ck.LTRBRect(clip.minX, clip.minY, clip.maxX, clip.maxY),
      ck.ClipOp.Intersect,
      true
    )
    for (const tile of tiles) {
      drawTileShrunk(renderer, canvas, paint, tile)
    }
  } finally {
    canvas.restore()
    paint.delete()
  }
}
