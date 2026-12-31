import { isEqual } from 'es-toolkit/predicate'

import type { Fill, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { svgMatrix } from '@open-pencil/scene-graph/css'
import {
  cropPlacement,
  imageDataURL,
  imageFillMatrix,
  imageSize,
  svgDataURL,
  tileScale,
  turnedImage
} from '@open-pencil/scene-graph/images'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import type { Size } from '@open-pencil/scene-graph/primitives'
import { shaderOfPaint } from '@open-pencil/scene-graph/shaders'

import type { DesignElement, DesignStyleDeclaration } from '../types'
import { dataURLToCSS, px } from './css'
import { serializeNode } from './html'
import { becomeContainingBlock, percent } from './position'

const factor = (value: number) => Number(value.toFixed(6))

/** The layer's one visible fill when it is a picture, which the layer's own `<img>` can draw. */
export function pictureFill(node: SceneNode): Fill | undefined {
  const shown = node.fills.filter(({ visible }) => visible)
  const fill = shown.length === 1 ? shown.at(0) : undefined
  return fill?.type === 'IMAGE' && !shaderOfPaint(node, fill) ? fill : undefined
}

/** A crop's placement (`cropPlacement`), or undefined for one that shows the picture whole. */
function partialCrop(fill: Fill): Mat3 | undefined {
  const placement = cropPlacement(fill)
  if (!placement || isEqual(placement, Matrix.identity())) return undefined
  return placement
}

/**
 * Whether the layer is a cropped picture, which `object-fit` cannot place: an `<img>` inside the
 * layer's own element then draws it. A layer with children draws its picture as its background.
 */
export function cropsPicture(node: SceneNode): boolean {
  const fill = pictureFill(node)
  return node.childIds.length === 0 && fill !== undefined && partialCrop(fill) !== undefined
}

/**
 * The picture's place in shares of the box around it, so it resizes with the layer as the crop
 * does on the canvas. A turned, skewed, or mirrored crop is a matrix over the box instead.
 */
function placementStyle(placement: Mat3, node: SceneNode): DesignStyleDeclaration {
  const [a, c, x, b, d, y] = placement
  if (b === 0 && c === 0 && a > 0 && d > 0) {
    return { left: percent(x), top: percent(y), width: percent(a), height: percent(d) }
  }
  // CSS applies the matrix in pixels, where the box is not the square the crop is written on.
  const ratio = node.width / node.height
  const axes = [a, b / ratio, c * ratio, d].map(factor).join(', ')
  return {
    left: '0',
    top: '0',
    width: '100%',
    height: '100%',
    transform: `translate(${percent(x)}, ${percent(y)}) matrix(${axes}, 0, 0)`,
    'transform-origin': '0 0'
  }
}

/**
 * The `<img>` that draws a cropped picture inside its layer's element (`cropsPicture`), whose
 * style is changed to hold and clip it; none when the document lacks the picture's file.
 */
export function croppedPicture(
  graph: SceneGraph,
  node: SceneNode,
  hostStyle: DesignStyleDeclaration
): DesignElement[] {
  const fill = cropsPicture(node) ? pictureFill(node) : undefined
  const placement = fill && partialCrop(fill)
  const bytes = fill?.imageHash ? graph.images.get(fill.imageHash) : undefined
  if (!fill || !placement || !bytes) return []
  becomeContainingBlock(hostStyle)
  hostStyle.overflow = 'hidden'
  // Behind the element's own stroke, which an outline draws and a positioned picture would cover.
  hostStyle.isolation = 'isolate'
  const picture: DesignElement = {
    type: 'element',
    tagName: 'img',
    attrs: { src: imageDataURL(bytes) },
    inlineStyle: {
      position: 'absolute',
      'z-index': '-1',
      // A stylesheet's reset may hold every image to its container's width.
      'max-width': 'none',
      ...placementStyle(placement, node),
      ...(fill.opacity < 1 && { opacity: String(fill.opacity) })
    },
    children: []
  }
  return [picture]
}

/** One picture as a layer of a CSS background. */
export interface BackgroundPicture {
  image: string
  size: string
  position: string
  repeat: string
}

/** The picture drawn over an area of `size` by `placement`, faded as its fill is, as an SVG. */
function pictureSVG(fill: Fill, url: string, picture: Size, size: Size, placement: Mat3): string {
  const width = factor(size.width)
  const height = factor(size.height)
  const image: DesignElement = {
    type: 'element',
    tagName: 'image',
    attrs: {
      href: url,
      width: String(picture.width),
      height: String(picture.height),
      preserveAspectRatio: 'none',
      opacity: String(fill.opacity),
      transform: svgMatrix(placement)
    },
    children: []
  }
  const root: DesignElement = {
    type: 'element',
    tagName: 'svg',
    attrs: {
      xmlns: 'http://www.w3.org/2000/svg',
      width: String(width),
      height: String(height),
      viewBox: `0 0 ${width} ${height}`,
      // A background's size stretches it with its layer, as the canvas stretches a crop.
      preserveAspectRatio: 'none'
    },
    children: [image]
  }
  return svgDataURL(serializeNode(root))
}

/**
 * A picture as a background draws it, and its size. CSS neither fades nor turns a background, so
 * a picture whose fill does is drawn faded and turned by an SVG of the size it then takes.
 */
function backgroundArtwork(fill: Fill, bytes: Uint8Array): { url: string; size: Size | null } {
  const url = imageDataURL(bytes)
  const size = imageSize(bytes)
  if (!size || (!fill.imageRotation && fill.opacity >= 1)) return { url, size }
  const turned = turnedImage(fill, size)
  return { url: pictureSVG(fill, url, size, turned, turned.placement), size: turned }
}

/**
 * A cropped picture as a background stretched over its layer: an SVG of the layer's area, or the
 * picture itself where it shows whole.
 */
function croppedBackground(node: SceneNode, fill: Fill, bytes: Uint8Array): string {
  const url = imageDataURL(bytes)
  if (!partialCrop(fill) && fill.opacity >= 1) return url
  return pictureSVG(fill, url, node, node, imageFillMatrix(fill, node, node.width, node.height))
}

/**
 * A picture fill as a background, placed as the canvas places it: Fill, Fit, a crop, or tiles at
 * their size. None for a picture the document lacks, or one the layer's own `<img>` draws, which a
 * layer with children or other fills has none of.
 */
export function backgroundPicture(
  graph: SceneGraph,
  node: SceneNode,
  fill: Fill
): BackgroundPicture | undefined {
  if (fill.type !== 'IMAGE' || shaderOfPaint(node, fill)) return undefined
  if (node.childIds.length === 0 && pictureFill(node) === fill) return undefined
  const bytes = fill.imageHash ? graph.images.get(fill.imageHash) : undefined
  if (!bytes) return undefined
  const placed = { position: 'center', repeat: 'no-repeat' }
  if (cropPlacement(fill)) {
    const image = dataURLToCSS(croppedBackground(node, fill, bytes))
    return { ...placed, image, size: '100% 100%' }
  }
  const { url, size } = backgroundArtwork(fill, bytes)
  const image = dataURLToCSS(url)
  if (fill.imageScaleMode === 'FIT') return { ...placed, image, size: 'contain' }
  if (fill.imageScaleMode !== 'TILE') return { ...placed, image, size: 'cover' }
  const scale = tileScale(fill)
  return {
    image,
    size: size ? `${px(size.width * scale)} ${px(size.height * scale)}` : 'auto',
    position: '0% 0%',
    repeat: 'repeat'
  }
}
