import { clamp } from 'es-toolkit'

import type { ViewportTransform } from '@open-pencil/core/geometry'
import { unionVisualBounds, type VisualBounds } from '@open-pencil/scene-graph/geometry'
import type { Size } from '@open-pencil/scene-graph/primitives'

/** The most room the minimap takes, in CSS pixels; it shrinks to the page's shape inside it. */
export const MINIMAP_MAX_WIDTH = 160
export const MINIMAP_MAX_HEIGHT = 120
/** The shortest side the minimap keeps, so a long thin page still has room to press. */
export const MINIMAP_MIN_SIDE = 56
/** Space kept between the fitted content and the minimap's edge, in CSS pixels. */
export const MINIMAP_INSET = 8

/** Thumbnails are drawn at a power of two between these, so a slightly rescaled map reuses them. */
const MIN_THUMBNAIL_SIZE = 8
const MAX_THUMBNAIL_SIZE = 1024

/** How the minimap places the world: a world point lands at `world * scale + offset`. */
export interface MinimapTransform {
  scale: number
  offsetX: number
  offsetY: number
}

/** The part of the page a canvas `width` by `height` CSS pixels shows. */
export function viewportBounds(
  view: ViewportTransform,
  width: number,
  height: number
): VisualBounds {
  return {
    minX: -view.panX / view.zoom,
    minY: -view.panY / view.zoom,
    maxX: (width - view.panX) / view.zoom,
    maxY: (height - view.panY) / view.zoom
  }
}

/**
 * The world the minimap shows: the page's content and the part on screen, so the map always shows
 * where the view is. Past the content's edge it widens as the view goes, where showing the content
 * alone until the view left it made the map jump out, and back in each time the view paused. While
 * the view moves, the world only grows from `previous`; once the view settles it fits again.
 */
export function minimapWorld(
  content: VisualBounds | null,
  viewport: VisualBounds,
  previous: VisualBounds | null,
  settled: boolean
): VisualBounds {
  const fitted = unionVisualBounds(content, viewport) ?? viewport
  return settled || !previous ? fitted : (unionVisualBounds(previous, fitted) ?? fitted)
}

/**
 * The minimap's size for a page whose content covers `content`: the content's shape, as large as
 * fits the most room the minimap takes, and never thinner than its shortest side.
 */
export function minimapSize(content: VisualBounds | null): Size {
  if (!content) return { width: MINIMAP_MAX_WIDTH, height: MINIMAP_MAX_HEIGHT }
  const width = Math.max(content.maxX - content.minX, 1)
  const height = Math.max(content.maxY - content.minY, 1)
  const scale = Math.min(
    (MINIMAP_MAX_WIDTH - MINIMAP_INSET * 2) / width,
    (MINIMAP_MAX_HEIGHT - MINIMAP_INSET * 2) / height
  )
  return {
    width: clamp(
      Math.round(width * scale + MINIMAP_INSET * 2),
      MINIMAP_MIN_SIDE,
      MINIMAP_MAX_WIDTH
    ),
    height: clamp(
      Math.round(height * scale + MINIMAP_INSET * 2),
      MINIMAP_MIN_SIDE,
      MINIMAP_MAX_HEIGHT
    )
  }
}

/** Fits `world` inside a minimap of `size`, centred, keeping its proportions. */
export function fitMinimap(world: VisualBounds, size: Size): MinimapTransform {
  const worldWidth = Math.max(world.maxX - world.minX, 1)
  const worldHeight = Math.max(world.maxY - world.minY, 1)
  const scale = Math.min(
    (size.width - MINIMAP_INSET * 2) / worldWidth,
    (size.height - MINIMAP_INSET * 2) / worldHeight
  )
  return {
    scale,
    offsetX: (size.width - worldWidth * scale) / 2 - world.minX * scale,
    offsetY: (size.height - worldHeight * scale) / 2 - world.minY * scale
  }
}

export function minimapToWorld(transform: MinimapTransform, x: number, y: number) {
  return {
    x: (x - transform.offsetX) / transform.scale,
    y: (y - transform.offsetY) / transform.scale
  }
}

/** `bounds` on the minimap, in CSS pixels. */
export function boundsOnMinimap(transform: MinimapTransform, bounds: VisualBounds) {
  return {
    x: bounds.minX * transform.scale + transform.offsetX,
    y: bounds.minY * transform.scale + transform.offsetY,
    width: (bounds.maxX - bounds.minX) * transform.scale,
    height: (bounds.maxY - bounds.minY) * transform.scale
  }
}

/**
 * The pan that puts the world point `(x, y)` at the centre of a canvas `width` by `height` CSS
 * pixels, at the view's zoom.
 */
export function panToCenter(
  view: ViewportTransform,
  x: number,
  y: number,
  width: number,
  height: number
): { panX: number; panY: number } {
  return { panX: width / 2 - x * view.zoom, panY: height / 2 - y * view.zoom }
}

/**
 * The thumbnail size, in device pixels, for a layer whose longest side is `worldLongest` on a
 * map at `scale`: the next power of two, so small changes of scale reuse the thumbnails drawn.
 * Null for a layer too small to see.
 */
export function thumbnailSize(
  worldLongest: number,
  scale: number,
  pixelRatio: number
): number | null {
  const pixels = worldLongest * scale * pixelRatio
  if (!(pixels >= 1)) return null
  const size = 2 ** Math.ceil(Math.log2(pixels))
  return Math.min(MAX_THUMBNAIL_SIZE, Math.max(MIN_THUMBNAIL_SIZE, size))
}

/** The most device pixels the page's content takes on a minimap of `size`, inside its edge. */
export function pagePictureSize(size: Size, pixelRatio: number): Size {
  return {
    width: Math.ceil((size.width - MINIMAP_INSET * 2) * pixelRatio),
    height: Math.ceil((size.height - MINIMAP_INSET * 2) * pixelRatio)
  }
}
