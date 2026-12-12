import { parseCSSURLs, splitCSSLayers } from '@open-pencil/scene-graph/css'
import { imageHeader, parseDataURL } from '@open-pencil/scene-graph/images'

import type { DesignElement } from '../types'
import { mergedStyle, pickStyle } from './css-values'

/** What an `<img>` shows: a raster image's bytes, or an SVG's markup. */
export type ImagePicture = { kind: 'raster'; bytes: Uint8Array } | { kind: 'svg'; markup: string }

/** The media type a browser draws as SVG in an image. */
export const SVG_TYPE = 'image/svg+xml'

/**
 * Whether an element shows a picture of its own: an `<img>`, whose runtime may load it from
 * `srcset` alone, and a `<video>` with a `poster`, which a browser shows until the video plays.
 */
export function showsPicture(element: DesignElement): boolean {
  const tag = element.tagName.toLowerCase()
  return tag === 'img' || (tag === 'video' && Boolean(element.attrs.poster))
}

/** The address an element's own picture is written at: an `<img>`'s `src`, a `<video>`'s `poster`. */
export function pictureSource(element: DesignElement): string | undefined {
  return element.tagName.toLowerCase() === 'video' ? element.attrs.poster : element.attrs.src
}

/**
 * The picture an `<img>` or a `<video>`'s poster shows: the one its runtime loaded, or the one its
 * address holds as a data URL. A PNG, JPEG, GIF, WebP, or AVIF is a raster image by its header;
 * SVG is SVG by its media type, as a browser shows SVG in an image only when it is served as
 * `image/svg+xml`. Null for an element that shows no picture or nothing it can draw.
 */
export function imagePicture(element: DesignElement): ImagePicture | null {
  if (!showsPicture(element)) return null
  const loaded = element.image
  const source = pictureSource(element)
  const inline = loaded || source === undefined ? null : parseDataURL(source)
  const bytes = loaded?.bytes ?? inline?.bytes
  if (!bytes) return null
  if (imageHeader(bytes)) return { kind: 'raster', bytes }
  const type = loaded ? loaded.contentType : inline?.mimeType
  return type === SVG_TYPE ? { kind: 'svg', markup: new TextDecoder().decode(bytes) } : null
}

/** SVG an element draws, and for a mask, the color its shapes take. */
export interface ElementSVG {
  markup: string
  /** The element's background, which shows through a mask's shapes and nowhere else. */
  paint?: string
  /** A mask's `mask-size` and `mask-position`, which place its picture in the element's box. */
  placement?: { size: string; position: string }
}

/**
 * The picture an element's `mask-image` shows: the one its runtime loaded, or the one a data URL
 * holds, as a raster image by its header or SVG by its media type.
 */
function maskPicture(element: DesignElement): ImagePicture | null {
  const url = parseCSSURLs(pickStyle(mergedStyle(element), 'mask-image')).at(0)
  const loaded = element.maskImage
  const data = loaded || !url ? null : parseDataURL(url)
  const bytes = loaded?.bytes ?? data?.bytes
  if (!bytes) return null
  if (imageHeader(bytes)) return { kind: 'raster', bytes }
  const type = loaded ? loaded.contentType : data?.mimeType
  return type === SVG_TYPE ? { kind: 'svg', markup: new TextDecoder().decode(bytes) } : null
}

/**
 * The SVG an element's `mask-image` shows, as CSS icons such as Iconify's and VitePress's draw:
 * the background shows through its shapes. Null for any other mask.
 */
export function maskSVG(element: DesignElement): ElementSVG | null {
  const picture = maskPicture(element)
  if (picture?.kind !== 'svg') return null
  const style = mergedStyle(element)
  const first = (property: string) =>
    splitCSSLayers(pickStyle(style, property) ?? '')
      .at(0)
      ?.trim()
  return {
    markup: picture.markup,
    paint: pickStyle(style, 'background-color'),
    placement: { size: first('mask-size') ?? 'auto', position: first('mask-position') ?? '0% 0%' }
  }
}

/** The raster image an element's `mask-image` shows, whose alpha the background shows through. */
export function maskRaster(element: DesignElement): Uint8Array | null {
  const picture = maskPicture(element)
  return picture?.kind === 'raster' ? picture.bytes : null
}

/** The SVG an element draws: the picture an `<img>` shows, or the mask its background shows through. */
export function elementSVG(element: DesignElement): ElementSVG | null {
  const picture = imagePicture(element)
  if (picture?.kind === 'svg') return { markup: picture.markup }
  return maskSVG(element)
}

/**
 * Whether an element becomes the artwork of the SVG it draws, as inline SVG does: an image or a
 * video's poster showing an SVG, over the sources a video holds, or an element an SVG masks that
 * holds nothing that shows, such as an icon. A mask over content keeps the content.
 */
export function isSVGArtwork(element: DesignElement): boolean {
  if (imagePicture(element)?.kind === 'svg') return true
  const holdsNothing = element.children.every(
    (child) => child.type === 'text' && child.text.trim() === ''
  )
  return holdsNothing && maskSVG(element) !== null
}
