import type { Canvas, FilterMode, Image as CKImage } from '@open-pencil/canvaskit'
import { intersectVisualBounds } from '@open-pencil/scene-graph/geometry'

import type { SkiaRenderer } from '#core/canvas/renderer/skia'

import { type CachedTile, type TileImageCache, type TileView } from './cache'
import { TILE_DEVICE_SIZE, type TileKey, tileWorldBounds, type TileWorldBounds } from './geometry'
import {
  differsBeforeChange,
  emptyTileCoverage,
  tileCoverage,
  tileCovers,
  tileHoles,
  tileInView
} from './tile-view'

export interface VisiblePresentation {
  exact: Array<{ key: TileKey; tile: CachedTile }>
  /** The available parts of exact tiles whose other regions still need stand-ins. */
  partialExact: CachedTile[]
  fallback: Array<{ key: TileKey; tiles: CachedTile[]; clip?: TileWorldBounds }>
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
  view: TileView = 'latest',
  viewport?: TileWorldBounds
): VisiblePresentation {
  const presentation: VisiblePresentation = {
    exact: [],
    partialExact: [],
    fallback: [],
    uncovered: 0,
    uncoveredContent: 0,
    incompleteContent: 0,
    beforeChange: false
  }
  let levels: number[] | undefined
  for (const { key, tile: cached } of visible) {
    const bounds = tileWorldBounds(key)
    const visibleArea = viewport ? (intersectVisualBounds(bounds, viewport) ?? bounds) : bounds
    const area = content
      ? (intersectVisualBounds(visibleArea, content) ?? visibleArea)
      : visibleArea
    const tile = cached && tileInView(cached, view)
    if (tile && tileCovers(tile, area)) {
      presentation.exact.push({ key, tile })
      if (differsBeforeChange(tile, visibleArea)) presentation.beforeChange = true
      continue
    }
    levels ??= cache.fallbackLevels(pageId, level)
    presentPartial(
      presentation,
      cache,
      key,
      tile,
      levels,
      { required: area, visible: visibleArea },
      content,
      view
    )
  }
  return presentation
}

function presentPartial(
  presentation: VisiblePresentation,
  cache: TileImageCache,
  key: TileKey,
  tile: CachedTile | null,
  levels: number[],
  region: { required: TileWorldBounds; visible: TileWorldBounds },
  content: TileWorldBounds | null,
  view: TileView
): void {
  const { required: area, visible } = region
  const exact = tile ? tileCoverage(tile, area) : []
  const visibleExact = tile && (exact.length > 0 || tileCoverage(tile, visible).length > 0)
  if (tile && visibleExact) {
    presentation.partialExact.push(tile)
    if (differsBeforeChange(tile, visible)) presentation.beforeChange = true
  }
  const holes = tileHoles(tile, area, exact)
  let any = exact.length > 0
  let complete = true
  for (const hole of holes) {
    const coverage = cache.fallbackCoverage(key, levels, hole, view)
    if (!coverage) {
      complete = false
      continue
    }
    any = true
    // The stand-ins draw under only the unavailable part of an exact tile.
    presentation.fallback.push({
      key,
      tiles: coverage.tiles,
      clip: visibleExact ? hole : undefined
    })
    const drawn = visibleExact ? hole : visible
    if (coverage.tiles.some((tile) => differsBeforeChange(tile, drawn)))
      presentation.beforeChange = true
    if (!coverage.complete) complete = false
  }
  if (!any && !visibleExact) presentation.uncovered++
  if (content && intersectVisualBounds(visible, content)) {
    if (!any) presentation.uncoveredContent++
    if (!complete) presentation.incompleteContent++
  }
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
  const clipRect = (bounds: TileWorldBounds, op: typeof renderer.ck.ClipOp.Intersect) =>
    canvas.clipRect(
      renderer.ck.LTRBRect(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY),
      op,
      false
    )
  const drawImage = (image: CKImage, bounds: TileWorldBounds, filter: FilterMode) =>
    canvas.drawImageRectOptions(
      image,
      source,
      renderer.ck.LTRBRect(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY),
      filter,
      renderer.ck.MipmapMode.None,
      paint
    )
  const drawTile = (
    tile: CachedTile,
    filter: FilterMode,
    holes: TileWorldBounds[] = [],
    clip?: TileWorldBounds
  ) => {
    const bounds = tileWorldBounds(tile.key)
    if (holes.length) canvas.save()
    for (const region of holes) clipRect(region, renderer.ck.ClipOp.Difference)
    if (tile.image) {
      // A small fallback hole already clips the canvas. Replaying disjoint masks for
      // every such hole costs native clip calls without changing any drawn pixels.
      const excluded = clip
        ? tile.excluded?.filter((region) => intersectVisualBounds(region, clip))
        : tile.excluded
      if (excluded?.length) canvas.save()
      for (const region of excluded ?? []) clipRect(region, renderer.ck.ClipOp.Difference)
      drawImage(tile.image, bounds, filter)
      if (excluded?.length) canvas.restore()
    }
    for (const piece of tile.revealed ?? []) {
      if (!piece.image) continue
      for (const region of piece.regions) {
        if (clip && !intersectVisualBounds(region, clip)) continue
        canvas.save()
        clipRect(region, renderer.ck.ClipOp.Intersect)
        drawImage(piece.image, bounds, filter)
        canvas.restore()
      }
    }
    if (holes.length) canvas.restore()
  }
  try {
    for (const { tiles, key, clip } of presentation.fallback) {
      const bounds = clip ?? tileWorldBounds(key)
      canvas.save()
      clipRect(bounds, renderer.ck.ClipOp.Intersect)
      const hasEmpty =
        tiles.some((tile) => tile.excluded?.length || tile.revealed?.length) &&
        tiles.some((tile) => !tile.image || tile.revealed?.some((piece) => !piece.image))
      for (let i = 0; i < tiles.length; i++) {
        // An empty, nearer tile leaves the page background visible rather than an older image.
        const emptyOverlays = hasEmpty
          ? tiles.slice(i + 1).flatMap((tile) => emptyTileCoverage(tile, bounds))
          : []
        drawTile(tiles[i], renderer.ck.FilterMode.Linear, emptyOverlays, bounds)
      }
      canvas.restore()
    }
    // An exact tile sits texel on pixel; nearest sampling copies it, so float noise in the
    // viewport can never shift a value at a seam.
    for (const tile of presentation.partialExact) drawTile(tile, renderer.ck.FilterMode.Nearest)
    for (const { tile } of presentation.exact) drawTile(tile, renderer.ck.FilterMode.Nearest)
  } finally {
    paint.setBlendMode(renderer.ck.BlendMode.SrcOver)
  }
}
