import type { Surface } from '@open-pencil/canvaskit'
import type { ColorProfile, SceneGraph } from '@open-pencil/scene-graph'
import { toExtendedSRGB } from '@open-pencil/scene-graph/color'
import type { VisualBounds } from '@open-pencil/scene-graph/geometry'

import type { SkiaRenderer } from '#core/canvas'
import { documentImageInfo } from '#core/canvas/renderer/colors'
import {
  cachedPage,
  drawCachedPageInWorldSpace,
  someLevelHoldsPage,
  type ReadyPageTiles
} from '#core/canvas/renderer/tiles/snapshot'
import { makeOffscreenSurface } from '#core/canvas/renderer/tiles/surface-pool'
import { getPageColor } from '#core/figma-api/page-backgrounds'

import { readSurfacePixels, type RasterPixels } from './surface'
import { frameBounds, type ThumbnailFit, type ThumbnailFrame } from './thumbnail'

function finalTilesWithoutDotGrid(
  renderer: SkiaRenderer,
  graph: SceneGraph,
  pageId: string
): ReadyPageTiles | null {
  const tilesCarryDotGrid = renderer.pageDotGrid !== null
  if (tilesCarryDotGrid) {
    return null
  }
  return renderer.tiledScene.readyPageTiles(renderer, graph, pageId)
}

interface CachedThumbnailSize {
  width: number
  height: number
  fit?: ThumbnailFit
}

/**
 * Draws a page's thumbnail from the canvas's tiles on a surface of `colorSpace` and hands it to
 * `read`; null until some level of them holds the whole page as it is at `contentGeneration`.
 */
function drawCachedThumbnail<T>(
  renderer: SkiaRenderer,
  graph: SceneGraph,
  pageId: string,
  size: CachedThumbnailSize,
  contentGeneration: number,
  colorSpace: ColorProfile,
  read: (surface: Surface, frame: ThumbnailFrame) => T | null
): T | null {
  const tiles = finalTilesWithoutDotGrid(renderer, graph, pageId)
  if (!tiles) {
    return null
  }
  if (!someLevelHoldsPage(tiles, contentGeneration)) {
    return null
  }
  const content = renderer.renderedBounds.contentBounds(
    graph,
    graph.getNode(pageId)?.childIds ?? []
  )
  const frame = content && frameBounds(content, size.width, size.height, size.fit)
  const pageHasNothingToFrame = !frame
  if (pageHasNothingToFrame) {
    return null
  }
  const page = cachedPage(tiles, frame.bounds, contentGeneration, frame.scale)
  if (!page) {
    return null
  }
  const { ck } = renderer
  const surface = makeOffscreenSurface(
    renderer,
    documentImageInfo(ck, colorSpace, frame.width, frame.height)
  )
  if (!surface) {
    return null
  }
  try {
    const canvas = surface.getCanvas()
    const background = toExtendedSRGB(getPageColor(graph.getNode(pageId)), graph.documentColorSpace)
    canvas.clear(ck.Color4f(background.r, background.g, background.b, 1))
    canvas.translate(-frame.bounds.minX * frame.scale, -frame.bounds.minY * frame.scale)
    canvas.scale(frame.scale, frame.scale)
    drawCachedPageInWorldSpace(renderer, canvas, page)
    surface.flush()
    return read(surface, frame)
  } finally {
    surface.delete()
  }
}

/** A page's thumbnail as a PNG in sRGB, drawn from the canvas's tiles, or null until they hold it. */
export function renderCachedThumbnail(
  renderer: SkiaRenderer,
  graph: SceneGraph,
  pageId: string,
  size: CachedThumbnailSize,
  contentGeneration: number
): Uint8Array<ArrayBuffer> | null {
  return drawCachedThumbnail(
    renderer,
    graph,
    pageId,
    size,
    contentGeneration,
    'srgb',
    (surface) => {
      const image = surface.makeImageSnapshot()
      try {
        const encoded = image.encodeToBytes(renderer.ck.ImageFormat.PNG, 100)
        return encoded ? new Uint8Array(encoded) : null
      } finally {
        image.delete()
      }
    }
  )
}

/**
 * A page's thumbnail as pixels in the document's color space, with the page region they cover,
 * drawn from the canvas's tiles, or null until they hold it.
 */
export function readCachedThumbnail(
  renderer: SkiaRenderer,
  graph: SceneGraph,
  pageId: string,
  size: CachedThumbnailSize,
  contentGeneration: number
): { pixels: RasterPixels; bounds: VisualBounds } | null {
  const colorSpace = graph.documentColorSpace
  return drawCachedThumbnail(
    renderer,
    graph,
    pageId,
    size,
    contentGeneration,
    colorSpace,
    (surface, { width, height, bounds }) => {
      const pixels = readSurfacePixels(renderer.ck, surface, width, height, colorSpace)
      return pixels ? { pixels, bounds } : null
    }
  )
}
