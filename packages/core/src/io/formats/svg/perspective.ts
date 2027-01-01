import type { ColorProfile, SceneNode } from '@open-pencil/scene-graph'
import { CSS_BLEND_MODE, svgMatrix } from '@open-pencil/scene-graph/css'
import { imageDataURL } from '@open-pencil/scene-graph/images'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import {
  getDrawnWorldMatrix,
  holdsPlanes,
  isAffine,
  layerTilt,
  sharesSpace,
  withoutPerspective,
  type LayerTilt
} from '@open-pencil/scene-graph/transform3d'

import type { LayerPicture } from '#core/io/formats/raster/layer-picture'

import type { SVGExportContext } from './defs'
import { unsupportedEffectWarning } from './effects'
import { svg, type SVGNode } from './node'
import { round } from './paths'

export type SVGLayerPictures = (node: SceneNode, colorSpace: ColorProfile) => LayerPicture | null

/**
 * How an SVG draws a layer with a 3D transform. SVG transforms keep parallel lines parallel, so
 * they hold a turn without perspective whole, and one in perspective is drawn as a picture.
 */
export type SVGTilt = { kind: 'transform'; matrix: Mat3 } | { kind: 'picture' } | { kind: 'hidden' }

/** `tilt` as an SVG draws `node` with it, whose centre is at `centre` before it. */
export function svgTilt(
  node: SceneNode,
  tilt: LayerTilt,
  centre: Vector,
  ctx: SVGExportContext
): SVGTilt {
  if (ctx.layerPictures && holdsPlanes(ctx.graph, node)) return { kind: 'picture' }
  if (!tilt.shows) return { kind: 'hidden' }
  if (!isAffine(tilt.matrix) && ctx.layerPictures) return { kind: 'picture' }
  const matrix = withoutPerspective(tilt.matrix, centre)
  return matrix ? { kind: 'transform', matrix } : { kind: 'hidden' }
}

const LEVEL: LayerTilt = { matrix: Matrix.identity(), shows: true }

/** A layer's own 3D transform as an SVG draws it, or null for a layer without one. */
export function ownTilt(node: SceneNode, place: Mat3, ctx: SVGExportContext): SVGTilt | null {
  const tilt = layerTilt(ctx.graph, node)
  if (!tilt && !sharesSpace(node)) return null
  const centre = Matrix.mapPoint(place, { x: node.width / 2, y: node.height / 2 })
  return svgTilt(node, tilt ?? LEVEL, centre, ctx)
}

/** The picture of a layer, where `fromPage` places the page in the SVG element that holds it. */
export function layerPicture(
  node: SceneNode,
  fromPage: Mat3,
  ctx: SVGExportContext
): SVGNode | null {
  const picture = ctx.layerPictures?.(node, ctx.colors.to)
  if (!picture) return null
  // What is behind the layer is not in its picture, so neither is what the layer does to it.
  for (const effect of node.effects) {
    if (effect.visible && (effect.type === 'BACKGROUND_BLUR' || effect.type === 'GLASS')) {
      ctx.onWarning?.(unsupportedEffectWarning(node, effect, 'SVG'))
    }
  }
  const { minX, minY, maxX, maxY } = picture.bounds
  // The picture has the layer's opacity, and what it blends with is the SVG's.
  const blend = CSS_BLEND_MODE[node.blendMode]
  const blends = blend && blend !== 'normal' && node.blendMode !== 'PASS_THROUGH'
  return svg('image', {
    href: imageDataURL(picture.data),
    x: round(minX),
    y: round(minY),
    width: round(maxX - minX),
    height: round(maxY - minY),
    transform: svgMatrix(fromPage, 2),
    style: blends ? `mix-blend-mode: ${blend}` : undefined
  })
}

/** From the page to the axes of the layer that holds `node`. */
export function pageToParent(node: SceneNode, ctx: SVGExportContext): Mat3 | null {
  const parent = node.parentId ? ctx.graph.getNode(node.parentId) : undefined
  return parent ? Matrix.invert(getDrawnWorldMatrix(parent, ctx.graph)) : Matrix.identity()
}
