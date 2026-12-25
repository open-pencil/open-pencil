import type { Fill, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { imageDataURL, imageSize, svgDataURL } from '@open-pencil/scene-graph/images'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import type { Size } from '@open-pencil/scene-graph/primitives'
import { shaderOfPaint } from '@open-pencil/scene-graph/shaders'

import type { DesignElement, DesignStyleDeclaration } from '../types'
import { dataURLToCSS } from './css'
import { becomeContainingBlock } from './position'

const percent = (value: number) => `${Number((value * 100).toFixed(4))}%`
const px = (value: number) => `${factor(value)}px`
const factor = (value: number) => Number(value.toFixed(6))

/** The layer's first fill when it is a picture, as the projection reads one fill. */
export function pictureFill(node: SceneNode): Fill | undefined {
  const fill = node.fills.at(0)
  return fill?.type === 'IMAGE' && !shaderOfPaint(node, fill) ? fill : undefined
}

/**
 * Where a crop puts the whole picture over its layer, both taken as unit squares, or undefined
 * when the picture is not cropped or fills the layer exactly.
 */
function cropPlacement(fill: Fill): Mat3 | undefined {
  if (fill.imageScaleMode !== 'CROP' || !fill.imageTransform) return undefined
  const { m00, m01, m02, m10, m11, m12 } = fill.imageTransform
  if (m00 === 1 && m11 === 1 && !m01 && !m02 && !m10 && !m12) return undefined
  return Matrix.invert(Matrix.fromAffine(fill.imageTransform)) ?? undefined
}

/**
 * Whether the layer is a cropped picture, which `object-fit` cannot place: an `<img>` inside the
 * layer's own element then draws it. A layer with children draws its picture as its background.
 */
export function cropsPicture(node: SceneNode): boolean {
  const fill = pictureFill(node)
  return node.childIds.length === 0 && fill?.visible === true && cropPlacement(fill) !== undefined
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
  const placement = fill && cropPlacement(fill)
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

/** Where along an axis a background `share` of its box long starts `start` of the box in. */
function backgroundOffset(start: number, share: number): string {
  // CSS counts the percentage over the room the picture leaves, of which there is none here.
  if (share === 1) return '0%'
  return percent(start / (1 - share))
}

/**
 * A picture as a background draws it, and its size. CSS neither fades nor turns a background, so
 * a picture whose fill does is drawn faded and turned by an SVG of the size it then takes; a crop
 * holds its own turn.
 */
function backgroundArtwork(fill: Fill, bytes: Uint8Array): { url: string; size: Size | null } {
  const url = imageDataURL(bytes)
  const size = imageSize(bytes)
  const turn = fill.imageScaleMode === 'CROP' ? 0 : (fill.imageRotation ?? 0)
  if (!size || (turn === 0 && fill.opacity >= 1)) return { url, size }
  const radians = (turn * Math.PI) / 180
  const cos = Math.abs(Math.cos(radians))
  const sin = Math.abs(Math.sin(radians))
  const width = factor(size.width * cos + size.height * sin)
  const height = factor(size.width * sin + size.height * cos)
  const place = `translate(${width / 2} ${height / 2}) rotate(${turn}) translate(${-size.width / 2} ${-size.height / 2})`
  const image = `<image href="${url}" width="${size.width}" height="${size.height}" opacity="${fill.opacity}" transform="${place}"/>`
  // A crop stretches the picture, which an SVG otherwise fits by its proportions.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none">${image}</svg>`
  return { url: svgDataURL(svg), size: { width, height } }
}

/** A crop as a background's size and position, or undefined where none can place it. */
function croppedBackground(
  placement: Mat3
): Pick<BackgroundPicture, 'size' | 'position'> | undefined {
  const [width, c, x, b, height, y] = placement
  if (b !== 0 || c !== 0 || width <= 0 || height <= 0) return undefined
  // An axis the picture spans exactly but starts elsewhere on has no percentage for it.
  if ((width === 1 && x !== 0) || (height === 1 && y !== 0)) return undefined
  return {
    size: `${percent(width)} ${percent(height)}`,
    position: `${backgroundOffset(x, width)} ${backgroundOffset(y, height)}`
  }
}

/**
 * A picture fill of a layer with children as a background, placed as the canvas places it: Fill,
 * Fit, a crop, or tiles at their size. None for a turned crop, which no background is, or for a
 * picture the document lacks.
 */
export function backgroundPicture(
  graph: SceneGraph,
  node: SceneNode,
  fill: Fill
): BackgroundPicture | undefined {
  if (fill.type !== 'IMAGE' || node.childIds.length === 0 || shaderOfPaint(node, fill))
    return undefined
  const bytes = fill.imageHash ? graph.images.get(fill.imageHash) : undefined
  if (!bytes) return undefined
  const drawn = backgroundArtwork(fill, bytes)
  const placed = { image: dataURLToCSS(drawn.url), position: 'center', repeat: 'no-repeat' }
  const placement = cropPlacement(fill)
  if (placement) {
    const crop = croppedBackground(placement)
    return crop && { ...placed, ...crop }
  }
  if (fill.imageScaleMode === 'CROP') return { ...placed, size: '100% 100%' }
  if (fill.imageScaleMode === 'FIT') return { ...placed, size: 'contain' }
  if (fill.imageScaleMode !== 'TILE') return { ...placed, size: 'cover' }
  const scale = fill.scale && fill.scale > 0 ? fill.scale : 1
  const { size } = drawn
  return {
    ...placed,
    size: size ? `${px(size.width * scale)} ${px(size.height * scale)}` : 'auto',
    position: '0% 0%',
    repeat: 'repeat'
  }
}
