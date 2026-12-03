import type { Fill, ImageScaleMode, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { TRANSPARENT } from '@open-pencil/scene-graph/constants'
import { parseCSSURLs, splitCSSLayers } from '@open-pencil/scene-graph/css'
import { computeImageHash, imageHeader } from '@open-pencil/scene-graph/images'

import type { DesignElement, DesignStyleDeclaration } from '../types'
import { borderWidths, contentInsets, type ContentInsets } from './box'
import { pickStyle } from './css-values'
import { imagePicture, pictureSource, showsPicture } from './pictures'

const DOM_CSS_PLUGIN_ID = 'open-pencil-dom-css'
const IMAGE_SOURCE_URL_KEY = 'image-source-url'

function imageScaleModeFromObjectFit(value: string | undefined): ImageScaleMode | null {
  if (value === 'contain' || value === 'scale-down') return 'FIT'
  if (value === 'cover') return 'FILL'
  return null
}

/**
 * Fills an `<img>`, or a `<video>` with a poster, with the picture it shows, or keeps its address
 * when nothing could draw it.
 */
export function applyImageFill(
  graph: SceneGraph,
  node: SceneNode,
  element: DesignElement,
  style: DesignStyleDeclaration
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
  node.fills = [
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
 * A background picture to place once its layer has its final size, where its `background-size`
 * and `background-position` put it: see `placeBackgroundPictures`.
 */
export interface BackgroundPicture {
  nodeId: string
  imageHash: string
  /** The picture's own size, in pixels. */
  width: number
  height: number
  size: string
  position: string
  /** How far inside the layer's edges the box `background-origin` positions the picture in is. */
  origin: ContentInsets
  /** How far inside the layer's edges the box `background-clip` paints the picture in is. */
  clip: ContentInsets
}

const NO_INSETS: ContentInsets = { top: 0, right: 0, bottom: 0, left: 0 }

/** How far inside a box's edges its border box, padding box, or content box is. */
function boxInsets(box: string | undefined, style: DesignStyleDeclaration): ContentInsets {
  if (box === 'padding-box') return borderWidths(style)
  if (box === 'content-box') return contentInsets(style)
  return NO_INSETS
}

/**
 * The image fills an element's `background-image` layers paint, bottom to top as fills stack,
 * where CSS lists the top layer first: each a picture the runtime that styled the page loaded. A
 * picture repeated at its own size tiles the layer now; any other is added to `pictures`, to be
 * placed once the layer has its size. Gradients and pictures the runtime did not load add none.
 */
export function backgroundImageFills(
  graph: SceneGraph,
  node: SceneNode,
  element: DesignElement,
  style: DesignStyleDeclaration,
  pictures: BackgroundPicture[]
): Fill[] {
  const loaded = element.backgroundImages
  if (!loaded || loaded.length === 0) return []
  const layers = splitCSSLayers(pickStyle(style, 'background-image') ?? '')
  const layerStyle = backgroundLayerStyles(style)
  const fills: Fill[] = []
  // Bottom layer first, as fills stack and as the placed pictures are added.
  for (const [index, layer] of [...layers.entries()].toReversed()) {
    const [url] = parseCSSURLs(layer)
    const bytes = url ? loaded.find((picture) => picture.url === url)?.bytes : undefined
    const header = bytes && imageHeader(bytes)
    if (!bytes || !header) continue
    const imageHash = computeImageHash(bytes)
    graph.images.set(imageHash, bytes)
    const { size, position, repeat, origin, clip } = layerStyle(index)
    if (tiles(size, repeat)) {
      fills.push({
        type: 'IMAGE',
        imageHash,
        imageScaleMode: 'TILE',
        color: TRANSPARENT,
        opacity: 1,
        visible: true
      })
      continue
    }
    pictures.push({
      nodeId: node.id,
      imageHash,
      width: header.width,
      height: header.height,
      size: size ?? 'auto',
      position: position ?? '0% 0%',
      origin: boxInsets(origin ?? 'padding-box', style),
      clip: boxInsets(clip ?? 'border-box', style)
    })
  }
  return fills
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
