import type { SceneGraph } from '@open-pencil/scene-graph'
import { toExtendedSRGB } from '@open-pencil/scene-graph/color'

import type { SkiaRenderer } from '#core/canvas'
import { pageHasLayoutGrids } from '#core/canvas/layout-grids'
import {
  cachedPage,
  drawCachedPageInWorldSpace,
  someLevelHoldsPage,
  type ReadyPageTiles
} from '#core/canvas/renderer/tiles/snapshot'
import { makeOffscreenSurface } from '#core/canvas/renderer/tiles/surface-pool'
import { getPageColor } from '#core/figma-api/page-backgrounds'

import { thumbnailFrame, type ThumbnailFit } from './thumbnail'

/** The canvas's finished tiles of the page, when they hold the document alone, without guides. */
function finalTilesWithoutGuides(
  renderer: SkiaRenderer,
  graph: SceneGraph,
  pageId: string
): ReadyPageTiles | null {
  const tilesCarryDotGrid = renderer.pageDotGrid !== null
  const tilesCarryLayoutGrids = renderer.layoutGrids && pageHasLayoutGrids(graph, pageId)
  if (tilesCarryDotGrid || tilesCarryLayoutGrids) {
    return null
  }
  return renderer.tiledScene.readyPageTiles(renderer, graph, pageId)
}

export function renderCachedThumbnail(
  renderer: SkiaRenderer,
  graph: SceneGraph,
  pageId: string,
  size: { width: number; height: number; fit?: ThumbnailFit },
  contentGeneration: number
): Uint8Array<ArrayBuffer> | null {
  const tiles = finalTilesWithoutGuides(renderer, graph, pageId)
  if (!tiles) {
    return null
  }
  if (!someLevelHoldsPage(tiles, contentGeneration)) {
    return null
  }
  const frame = thumbnailFrame(graph, pageId, size.width, size.height, size.fit)
  const pageHasNothingToFrame = !frame
  if (pageHasNothingToFrame) {
    return null
  }
  const page = cachedPage(tiles, frame.bounds, contentGeneration, frame.scale)
  if (!page) {
    return null
  }
  const { ck } = renderer
  const surface = makeOffscreenSurface(renderer, {
    width: frame.width,
    height: frame.height,
    colorType: ck.ColorType.RGBA_8888,
    alphaType: ck.AlphaType.Premul,
    colorSpace: ck.ColorSpace.SRGB
  })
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
    const image = surface.makeImageSnapshot()
    try {
      const encoded = image.encodeToBytes(ck.ImageFormat.PNG, 100)
      return encoded ? new Uint8Array(encoded) : null
    } finally {
      image.delete()
    }
  } finally {
    surface.delete()
  }
}
