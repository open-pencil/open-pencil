import type { Image as CKImage, Surface } from '@open-pencil/canvaskit'
import type { SceneGraph } from '@open-pencil/scene-graph'

import { paintPageBackground } from '#core/canvas/page/background'
import {
  type ChunkSearch,
  type RenderChunk,
  type RenderChunkIndex,
  type RenderChunkPictureCache,
  drawRenderChunkDirect
} from '#core/canvas/renderer/chunks'
import { rendererNow } from '#core/canvas/renderer/clock'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'

import type { CachedTile } from './cache'
import type { TileCostModel } from './cost'
import { TILE_DEVICE_SIZE, type TileKey, type TileWorldBounds, tileWorldBounds } from './geometry'
import type { TileJobResult } from './scheduler'
import { makeTileSurface, type TileSurfacePool } from './surface-pool'

/** The most device pixels a tile renders around itself for the backdrop effects drawn in it. */
const MAX_BACKDROP_MARGIN = 512

/** What a tile draws: the chunks over its region, and how far that region extends past it. */
export interface TileRegion {
  bounds: TileWorldBounds
  /** Device pixels the region extends past the tile on every side. */
  margin: number
  chunks: readonly RenderChunk[]
}

/**
 * What `key`'s tile draws. Glass and background blur read the canvas around what they draw, so
 * a tile they draw into also renders the chunks within their reach of it, and keeps the middle.
 */
export function tileRegion(index: RenderChunkIndex, key: TileKey): TileRegion {
  const { search, ...region } = tileRegionSearch(index, key)
  return { ...region, chunks: index.inPaintOrder(search) }
}

function tileRegionSearch(
  index: RenderChunkIndex,
  key: TileKey
): { bounds: TileWorldBounds; margin: number; search: ChunkSearch } {
  const bounds = tileWorldBounds(key)
  const search = index.searchUnordered(bounds)
  const reach = search.backdropReach
  if (reach === 0) return { bounds, margin: 0, search }
  const margin = Math.min(MAX_BACKDROP_MARGIN, Math.ceil(reach * key.level))
  const extra = margin / key.level
  const region = {
    minX: bounds.minX - extra,
    minY: bounds.minY - extra,
    maxX: bounds.maxX + extra,
    maxY: bounds.maxY + extra
  }
  return { bounds: region, margin, search: index.searchUnordered(region) }
}

export interface RenderedTile {
  key: TileKey
  /** Null for a tile with nothing in it. */
  image: CKImage | null
  chunkCount: number
  estimatedCost: number
  renderMs: number
  allocationMs: number
  drawMs: number
  flushMs: number
  snapshotMs: number
}

function isBoundedAtomicBlurChunk(graph: SceneGraph, chunk: RenderChunk): boolean {
  if (chunk.interruptible || chunk.kind !== 'subtree') return false
  const node = graph.getNode(chunk.nodeId)
  return (
    node?.effects.some(
      (effect) =>
        effect.visible && (effect.type === 'LAYER_BLUR' || effect.type === 'FOREGROUND_BLUR')
    ) === true
  )
}

/** A tile drawn onto its surface but not yet submitted. */
export interface DrawnTile {
  key: TileKey
  surface: Surface
  /** Device pixels the surface extends past the tile on every side; without any it is pooled. */
  margin: number
  chunkCount: number
  estimatedCost: number
  allocationMs: number
  drawMs: number
}

/** Draws `key`'s tile without submitting it. Null without a surface to draw on. */
export function drawTile(
  renderer: SkiaRenderer,
  graph: SceneGraph,
  index: RenderChunkIndex,
  key: TileKey,
  pictureCache: RenderChunkPictureCache,
  surfacePool: TileSurfacePool
): DrawnTile | RenderedTile | null {
  const startedAt = rendererNow()
  const { bounds, margin, chunks } = tileRegion(index, key)
  if (chunks.length === 0) return emptyTile(key, rendererNow() - startedAt)
  const surface =
    margin > 0
      ? makeTileSurface(renderer, TILE_DEVICE_SIZE + 2 * margin)
      : surfacePool.acquire(renderer)
  if (!surface) return null
  const allocationMs = rendererNow() - startedAt
  const canvas = surface.getCanvas()
  const previousDetail = renderer.images.detailScale
  renderer.images.detailScale = key.level
  canvas.save()
  let drawn = false
  try {
    const origin = { x: -bounds.minX * key.level, y: -bounds.minY * key.level }
    paintPageBackground(renderer, canvas, origin, key.level)
    canvas.scale(key.level, key.level)
    canvas.translate(-bounds.minX, -bounds.minY)
    canvas.clipRect(
      renderer.ck.LTRBRect(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY),
      renderer.ck.ClipOp.Intersect,
      false
    )

    const drawStartedAt = rendererNow()
    for (const chunk of chunks) {
      if (isBoundedAtomicBlurChunk(graph, chunk)) {
        const previous = renderer.boundEffectLayersToViewport
        renderer.boundEffectLayersToViewport = true
        try {
          drawRenderChunkDirect(renderer, canvas, graph, chunk)
        } finally {
          renderer.boundEffectLayersToViewport = previous
        }
        continue
      }
      const picture = pictureCache.get(renderer, graph, chunk)
      canvas.drawPicture(picture)
    }
    drawn = true
    return {
      key,
      surface,
      margin,
      chunkCount: chunks.length,
      estimatedCost: chunks.reduce((total, chunk) => total + chunk.estimatedCost, 0),
      allocationMs,
      drawMs: rendererNow() - drawStartedAt
    }
  } finally {
    canvas.restore()
    renderer.images.detailScale = previousDetail
    if (!drawn) releaseTileSurface({ surface, margin }, surfacePool)
  }
}

/**
 * Submits a drawn tile and takes its image. Unless `atOnce`, null while WebGL still compiles
 * programs it needs: the tile stays drawn, and submitting it again later picks up where it was, so
 * the frame shows what stands in for it rather than waiting.
 */
export function submitTile(
  tile: DrawnTile,
  surfacePool: TileSurfacePool,
  atOnce = false
): RenderedTile | null {
  const { surface, margin, ...drawn } = tile
  const flushStartedAt = rendererNow()
  // Each tile is submitted on its own: batched with its neighbours' draws, Skia may rasterize
  // the same glyphs and paths along different routes, and a tile rendered twice must match.
  if (atOnce) surface.flush()
  else if (!surface.tryFlush()) return null
  const flushMs = rendererNow() - flushStartedAt
  try {
    const snapshotStartedAt = rendererNow()
    const image =
      margin > 0
        ? surface.makeImageSnapshot([
            margin,
            margin,
            margin + TILE_DEVICE_SIZE,
            margin + TILE_DEVICE_SIZE
          ])
        : surface.makeImageSnapshot()
    const snapshotMs = rendererNow() - snapshotStartedAt
    return {
      ...drawn,
      image,
      renderMs: drawn.allocationMs + drawn.drawMs + flushMs + snapshotMs,
      flushMs,
      snapshotMs
    }
  } finally {
    releaseTileSurface(tile, surfacePool)
  }
}

export function releaseTileSurface(
  { surface, margin }: Pick<DrawnTile, 'surface' | 'margin'>,
  surfacePool: TileSurfacePool
): void {
  if (margin > 0) surface.dispose()
  else surfacePool.release(surface)
}

/** Whether a tile is drawn but not submitted, rather than rendered. */
export function isDrawnTile(tile: DrawnTile | RenderedTile): tile is DrawnTile {
  return 'surface' in tile
}

/** Renders `key`'s tile at once, waiting for any program WebGL has to compile. */
export function renderTile(...args: Parameters<typeof drawTile>): RenderedTile | null {
  const tile = drawTile(...args)
  return tile && isDrawnTile(tile) ? submitTile(tile, args[5], true) : tile
}

/** A tile over nothing: it costs no surface and draws as the page colour. */
function emptyTile(key: TileKey, renderMs: number): RenderedTile {
  return {
    key,
    image: null,
    chunkCount: 0,
    estimatedCost: 0,
    renderMs,
    allocationMs: 0,
    drawMs: 0,
    flushMs: 0,
    snapshotMs: 0
  }
}

/** The four tiles twice as fine that make up `key`, in reading order. */
export function childTileKeys(key: TileKey): TileKey[] {
  const level = key.level * 2
  return [0, 1].flatMap((dy) =>
    [0, 1].map((dx) => ({ pageId: key.pageId, level, x: key.x * 2 + dx, y: key.y * 2 + dy }))
  )
}

/**
 * Builds `key`'s tile from its four cached children instead of the scene: each child lands in
 * a quadrant at half size, and linear sampling at exactly twice the scale averages each pixel
 * from the four beneath it. The children are passed in the order of `childTileKeys`.
 */
export function downsampleTile(
  renderer: SkiaRenderer,
  key: TileKey,
  children: ReadonlyArray<CachedTile>,
  surfacePool: TileSurfacePool
): RenderedTile | null {
  const startedAt = rendererNow()
  if (children.every((child) => child.image === null)) {
    return emptyTile(key, rendererNow() - startedAt)
  }
  const allocationStartedAt = rendererNow()
  const surface = surfacePool.acquire(renderer)
  if (!surface) return null
  const allocationMs = rendererNow() - allocationStartedAt
  const canvas = surface.getCanvas()
  const half = TILE_DEVICE_SIZE / 2
  const paint = renderer.opacityPaint
  canvas.save()
  try {
    const background = renderer.renderColor(renderer.pageColor)
    canvas.clear(renderer.ck.Color4f(background.r, background.g, background.b, background.a))
    paint.setAlphaf(1)
    paint.setBlendMode(renderer.ck.BlendMode.Src)
    const drawStartedAt = rendererNow()
    children.forEach((child, index) => {
      if (!child.image) return
      const dx = (index % 2) * half
      const dy = Math.floor(index / 2) * half
      canvas.drawImageRectOptions(
        child.image,
        renderer.ck.LTRBRect(0, 0, TILE_DEVICE_SIZE, TILE_DEVICE_SIZE),
        renderer.ck.LTRBRect(dx, dy, dx + half, dy + half),
        renderer.ck.FilterMode.Linear,
        renderer.ck.MipmapMode.None,
        paint
      )
    })
    const drawMs = rendererNow() - drawStartedAt
    const flushStartedAt = rendererNow()
    surface.flush()
    const flushMs = rendererNow() - flushStartedAt
    const snapshotStartedAt = rendererNow()
    const image = surface.makeImageSnapshot()
    const snapshotMs = rendererNow() - snapshotStartedAt
    return {
      key,
      image,
      chunkCount: 0,
      estimatedCost: 0,
      renderMs: rendererNow() - startedAt,
      allocationMs,
      drawMs,
      flushMs,
      snapshotMs
    }
  } finally {
    paint.setBlendMode(renderer.ck.BlendMode.SrcOver)
    canvas.restore()
    surfacePool.release(surface)
  }
}

/** The scheduler's account of a rendered tile: over budget when it alone took longer than one. */
export function tileJobResult(tile: RenderedTile, budgetMs: number): TileJobResult {
  return {
    renderMs: tile.renderMs,
    overBudget: tile.renderMs > budgetMs,
    allocationMs: tile.allocationMs,
    drawMs: tile.drawMs,
    flushMs: tile.flushMs,
    snapshotMs: tile.snapshotMs,
    chunkCount: tile.chunkCount
  }
}

export function deleteRenderedTile(tile: RenderedTile): void {
  tile.image?.delete()
}

export function tileChunks(index: RenderChunkIndex, key: TileKey): readonly RenderChunk[] {
  return tileRegion(index, key).chunks
}

/**
 * The estimated time to render `key`: a tile over nothing is free, and any other takes the cost
 * model's estimate. Pictures still to record are left out, as recording stops at the budget.
 */
export function estimateTileCost(
  index: RenderChunkIndex,
  costs: TileCostModel,
  key: TileKey
): number {
  const { chunks } = tileRegionSearch(index, key).search
  if (chunks.length === 0) return 0
  return costs.estimate(key, chunks.length)
}

export type TileRecordingProgress = WeakMap<readonly RenderChunk[], number>

/**
 * Recording a chunk's picture is the dear part of a tile, so a tile whose chunks are not all
 * recorded yet records them until the frame's budget is spent and defers the rest; the tile
 * itself renders, from recorded pictures, on the frame that finds them all present. False when
 * some remain for the next frame.
 */
export function recordTilePictures(
  renderer: SkiaRenderer,
  graph: SceneGraph,
  index: RenderChunkIndex,
  pictureCache: RenderChunkPictureCache,
  progress: TileRecordingProgress,
  key: TileKey,
  budget: { now: () => number; remainingMs: number },
  onRecorded: (chunk: RenderChunk) => void
): boolean {
  const deadline = budget.now() + budget.remainingMs
  const chunks = tileChunks(index, key)
  const start = progress.get(chunks) ?? 0
  let recorded = 0
  // Pictures record at the tile's detail, so their image previews suit its level.
  const previousDetail = renderer.images.detailScale
  renderer.images.detailScale = key.level
  try {
    for (let visited = 0; visited < chunks.length; visited++) {
      const position = (start + visited) % chunks.length
      const chunk = chunks[position]
      if (chunk.kind === 'subtree' && !chunk.interruptible) continue
      if (pictureCache.has(renderer, chunk)) continue
      if (recorded > 0 && budget.now() >= deadline) {
        progress.set(chunks, position)
        return false
      }
      pictureCache.get(renderer, graph, chunk)
      onRecorded(chunk)
      recorded++
    }
  } finally {
    renderer.images.detailScale = previousDetail
  }
  progress.delete(chunks)
  return true
}
