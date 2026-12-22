import type { Fill, ImageScaleMode, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { TRANSPARENT } from '@open-pencil/scene-graph/constants'
import { parseCSSURLs, splitCSSLayers } from '@open-pencil/scene-graph/css'
import { computeImageHash, imageHeader } from '@open-pencil/scene-graph/images'

import type { DesignElement, DesignResource, DesignStyleDeclaration } from '../types'
import { borderWidths, contentInsets, type ContentInsets } from './box'
import { pickStyle } from './css-values'
import { isCSSGradient } from './gradients'
import { imagePicture, maskRaster, pictureSource, showsPicture, SVG_TYPE } from './pictures'

const DOM_CSS_PLUGIN_ID = 'open-pencil-dom-css'
const IMAGE_SOURCE_URL_KEY = 'image-source-url'

function imageScaleModeFromObjectFit(value: string | undefined): ImageScaleMode | null {
  if (value === 'contain' || value === 'scale-down') return 'FIT'
  if (value === 'cover') return 'FILL'
  return null
}

/**
 * Fills an `<img>`, or a `<video>` with a poster, with the picture it shows, over the fills its
 * backgrounds are, which show where the picture is clear, or keeps its address when nothing
 * could draw it. Backgrounds among `pictures` from `placedLater` on are the element's, to place
 * under the picture where they can be fills: see `BackgroundPicture.underPicture`.
 */
export function applyImageFill(
  graph: SceneGraph,
  node: SceneNode,
  element: DesignElement,
  style: DesignStyleDeclaration,
  pictures: BackgroundPicture[] = [],
  placedLater = pictures.length
): void {
  if (!showsPicture(element)) return
  const source = pictureSource(element)
  const picture = imagePicture(element)
  // A picture nothing could draw keeps its address, which exporting the layer writes back.
  if (picture?.kind !== 'raster') {
    if (source) {
      node.pluginData = [
        ...node.pluginData,
        { pluginId: DOM_CSS_PLUGIN_ID, key: IMAGE_SOURCE_URL_KEY, value: source }
      ]
    }
    return
  }

  const { bytes } = picture
  const imageHash = computeImageHash(bytes)
  graph.images.set(imageHash, bytes)
  for (const picture of pictures.slice(placedLater)) picture.underPicture = true
  node.fills = [
    ...node.fills,
    {
      type: 'IMAGE',
      imageHash,
      imageScaleMode: imageScaleModeFromObjectFit(pickStyle(style, 'object-fit')) ?? 'FILL',
      color: TRANSPARENT,
      opacity: 1,
      visible: true
    }
  ]
}

/** Whether a background layer repeats its picture at the picture's own size, as a tile does. */
function tiles(size: string | undefined, repeat: string | undefined): boolean {
  const sizing = size?.trim().toLowerCase() ?? 'auto'
  const repeats = repeat !== undefined && !repeat.includes('no-repeat')
  return repeats && (sizing === 'auto' || sizing === 'auto auto')
}

/**
 * What a background layer shows: a raster image, by its hash and its own size in pixels, SVG,
 * which is drawn as artwork, sized by its markup, or a CSS gradient, which has no size of its own
 * and is read for the box it is placed in.
 */
export type BackgroundImage =
  | {
      kind: 'raster'
      imageHash: string
      width: number
      height: number
      /**
       * Whether it paints over SVG artwork below it, which is a layer, so it is a layer too: a
       * fill would paint under the artwork.
       */
      overArtwork?: boolean
    }
  | { kind: 'mask'; imageHash: string; width: number; height: number }
  | { kind: 'svg'; markup: string }
  | { kind: 'gradient'; css: string; overArtwork?: boolean }

/** The axes a picture repeats along, from `background-repeat` or `mask-repeat`. */
export interface Repeat {
  x: boolean
  y: boolean
}

/**
 * The axes a `background-repeat` or `mask-repeat` value repeats along: `repeat-x` and `repeat-y`
 * one each, two values one per axis, and `repeat`, `space`, and `round` both, as their initial
 * value `repeat` does; `space` and `round` are read as `repeat`.
 */
export function repeatAxes(value: string | undefined): Repeat {
  const words = (value ?? 'repeat').trim().toLowerCase().split(/\s+/)
  const across = words.at(0) ?? 'repeat'
  const down = words.at(1)
  if (down !== undefined) return { x: across !== 'no-repeat', y: down !== 'no-repeat' }
  if (across === 'repeat-x') return { x: true, y: false }
  if (across === 'repeat-y') return { x: false, y: true }
  const repeats = across !== 'no-repeat'
  return { x: repeats, y: repeats }
}

/**
 * A background picture to place once its layer has its final size, where its `background-size`
 * and `background-position` put it: see `placeBackgroundPictures`.
 */
export interface BackgroundPicture {
  nodeId: string
  image: BackgroundImage
  size: string
  position: string
  repeat: Repeat
  /** How far inside the layer's edges the box `background-origin` positions the picture in is. */
  origin: ContentInsets
  /** How far inside the layer's edges the box `background-clip` paints the picture in is. */
  clip: ContentInsets
  /**
   * Whether its layer shows a picture of its own, as an `<img>` does, which paints over every
   * background: it is then a fill under that picture where it covers the layer, and left out
   * where it would be a layer of its own, as a partial or repeated one and SVG artwork are, since
   * a layer paints over its parent's fills, the picture among them.
   */
  underPicture?: boolean
}

const NO_INSETS: ContentInsets = { top: 0, right: 0, bottom: 0, left: 0 }

/** How far inside a box's edges its border box, padding box, or content box is. */
function boxInsets(box: string | undefined, style: DesignStyleDeclaration): ContentInsets {
  if (box === 'padding-box') return borderWidths(style)
  if (box === 'content-box') return contentInsets(style)
  return NO_INSETS
}

/**
 * The image fills an element's `background-image` layers paint now, bottom to top as fills
 * stack, where CSS lists the top layer first. A picture the runtime that styled the page loaded,
 * repeated at its own size with nothing placed below it, tiles the layer now. Any other picture
 * and every gradient is added to `pictures`, to be placed in that order once the layer has its
 * size, repeated there as its `background-repeat` says. A gradient clipped to the text and a
 * picture the runtime did not load add none.
 */
export function backgroundImageFills(
  graph: SceneGraph,
  node: SceneNode,
  element: DesignElement,
  style: DesignStyleDeclaration,
  pictures: BackgroundPicture[]
): Fill[] {
  const loaded = element.backgroundImages ?? []
  const layers = splitCSSLayers(pickStyle(style, 'background-image') ?? '')
  const layerStyle = backgroundLayerStyles(style)
  const fills: Fill[] = []
  /** Whether a layer below is placed later, which a fill made now would paint under. */
  let placedBelow = false
  let artworkBelow = false
  // Bottom layer first, as fills stack and as the placed pictures are added.
  for (const [index, layer] of [...layers.entries()].toReversed()) {
    const { size, position, repeat, origin, clip } = layerStyle(index)
    const [url] = parseCSSURLs(layer)
    const resource = url ? loaded.find((picture) => picture.url === url) : undefined
    const image = layerImage(graph, layer, resource, clip)
    if (!image) continue
    const placed = {
      nodeId: node.id,
      image,
      size: size || 'auto',
      position: position || '0% 0%',
      repeat: repeatAxes(repeat || undefined),
      origin: boxInsets(origin || 'padding-box', style),
      clip: boxInsets(clip || 'border-box', style)
    }
    if (image.kind === 'raster' && !placedBelow && tiles(size, repeat)) {
      fills.push({
        type: 'IMAGE',
        imageHash: image.imageHash,
        imageScaleMode: 'TILE',
        color: TRANSPARENT,
        opacity: 1,
        visible: true
      })
      continue
    }
    // Over SVG artwork, which is a layer, a fill would paint under it, so it is a layer too.
    const over = artworkBelow && image.kind !== 'svg' && image.kind !== 'mask'
    pictures.push(over ? { ...placed, image: { ...image, overArtwork: true } } : placed)
    placedBelow = true
    artworkBelow ||= image.kind === 'svg'
  }
  return fills
}

/**
 * What one `background-image` layer shows: the picture loaded for its `url()`, or a gradient
 * this reads that is not clipped to the text, which is the text's paint and not the box's.
 */
function layerImage(
  graph: SceneGraph,
  layer: string,
  resource: DesignResource | undefined,
  clip: string | undefined
): BackgroundImage | null {
  if (resource) return backgroundImage(graph, resource)
  return clip !== 'text' && isCSSGradient(layer) ? { kind: 'gradient', css: layer } : null
}

/**
 * Records the raster image an element's `mask-image` shows, to place where its `mask-size` and
 * `mask-position` put it once its layer has its size, as a background picture is placed: the
 * element's background shows through the image's alpha.
 */
export function recordRasterMask(
  graph: SceneGraph,
  node: SceneNode,
  element: DesignElement,
  style: DesignStyleDeclaration,
  pictures: BackgroundPicture[]
): void {
  const bytes = maskRaster(element)
  const header = bytes && imageHeader(bytes)
  if (!bytes || !header) return
  const imageHash = computeImageHash(bytes)
  graph.images.set(imageHash, bytes)
  const first = (property: string) =>
    splitCSSLayers(pickStyle(style, property) ?? '')
      .at(0)
      ?.trim()
  pictures.push({
    nodeId: node.id,
    image: { kind: 'mask', imageHash, width: header.width, height: header.height },
    size: first('mask-size') ?? 'auto',
    position: first('mask-position') ?? '0% 0%',
    repeat: repeatAxes(first('mask-repeat')),
    origin: boxInsets(first('mask-origin') ?? 'border-box', style),
    clip: boxInsets(first('mask-clip') ?? 'border-box', style)
  })
}

/**
 * What a loaded background picture shows: a raster image by its header, added to the graph's
 * images, or SVG by its media type, as a browser draws SVG only when it is served as SVG.
 */
function backgroundImage(graph: SceneGraph, resource: DesignResource): BackgroundImage | null {
  const { bytes } = resource
  const header = imageHeader(bytes)
  if (header) {
    const imageHash = computeImageHash(bytes)
    graph.images.set(imageHash, bytes)
    return { kind: 'raster', imageHash, width: header.width, height: header.height }
  }
  return resource.contentType === SVG_TYPE
    ? { kind: 'svg', markup: new TextDecoder().decode(bytes) }
    : null
}

/**
 * The background properties of each layer by its index, as CSS pairs them: a list shorter than
 * the layers repeats.
 */
function backgroundLayerStyles(style: DesignStyleDeclaration) {
  const list = (property: string) => splitCSSLayers(pickStyle(style, property) ?? '')
  const lists = {
    size: list('background-size'),
    position: list('background-position'),
    repeat: list('background-repeat'),
    origin: list('background-origin'),
    clip: list('background-clip')
  }
  const at = (values: string[], index: number) =>
    values.length > 0 ? values[index % values.length]?.trim() : undefined
  return (index: number) => ({
    size: at(lists.size, index),
    position: at(lists.position, index),
    repeat: at(lists.repeat, index),
    origin: at(lists.origin, index),
    clip: at(lists.clip, index)
  })
}
