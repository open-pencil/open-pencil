import type { Fill, VectorNetwork } from '@open-pencil/scene-graph'
import {
  computeAccurateBounds,
  intersectVisualBounds,
  rectToVisualBounds,
  strokeOverflow,
  unionVisualBounds,
  type VisualBounds
} from '@open-pencil/scene-graph/geometry'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { transformVectorNetwork } from '@open-pencil/scene-graph/vector-network'

import { isSVGPathShown } from '#core/icons/svg'
import type { SVGElementLayer, SVGMaskInfo } from '#core/icons/types'

import { objectBoxMatrix } from './boxes'
import { type VectorizedClip, vectorizeClips } from './clips'
import type { SVGVectorizeResult, VectorizedPath } from './to-vectors'
import type { SVGViewportMapping } from './transform'

/** A `<mask>` around one element: what it draws, as vectors in the target space. */
export interface VectorizedMask extends SVGVectorizeResult {
  type: SVGMaskInfo['type']
  /** False when the `<mask>` itself is hidden, so it masks nothing. */
  visible: boolean
  /** The mask's region, when it cuts off something the mask would let show. */
  region: VectorizedClip | null
}

/** Draws a mask's content as {@link SVGVectorizeResult} through `viewport`. */
type DrawMask = (
  content: Pick<SVGMaskInfo, 'paths' | 'texts'>,
  viewport: SVGViewportMapping
) => SVGVectorizeResult

/** An element with a mask, and the shown paths and texts drawn in it. */
interface MaskedElement {
  key: number
  mask: SVGMaskInfo
  paths: VectorizedPath[]
  hasText: boolean
}

function maskedElements(
  paths: readonly VectorizedPath[],
  texts: ReadonlyArray<{ elements: SVGElementLayer[] }>
): MaskedElement[] {
  const masked = new Map<number, MaskedElement>()
  const enclosing = (elements: readonly SVGElementLayer[]): MaskedElement[] =>
    elements.flatMap(({ key, mask }) => {
      if (!mask) return []
      const entry = masked.get(key) ?? { key, mask, paths: [], hasText: false }
      masked.set(key, entry)
      return [entry]
    })
  for (const path of paths) {
    const entries = enclosing(path.elements)
    if (isSVGPathShown(path)) for (const entry of entries) entry.paths.push(path)
  }
  for (const text of texts) {
    const entries = enclosing(text.elements)
    if (isSVGPathShown(text)) for (const entry of entries) entry.hasText = true
  }
  return [...masked.values()]
}

/** A viewport drawing content in fractions of a box through `box`, the box's matrix. */
function boxViewport([a, c, e, b, d, f]: Mat3): SVGViewportMapping {
  return {
    space: { x: 0, y: 0, width: 1, height: 1 },
    scaleX: 1,
    scaleY: 1,
    offsetX: 0,
    offsetY: 0,
    transform: `matrix(${a} ${b} ${c} ${d} ${e} ${f})`
  }
}

/** How far `paths` draw under `matrix`, strokes included, or null when there are none. */
function drawnBounds(paths: readonly VectorizedPath[], matrix: Mat3): VisualBounds | null {
  let bounds: VisualBounds | null = null
  for (const { vectorNetwork, strokes } of paths) {
    if (vectorNetwork.vertices.length === 0) continue
    const own = rectToVisualBounds(
      computeAccurateBounds(transformVectorNetwork(matrix, vectorNetwork))
    )
    const reach = strokeOverflow(strokes, undefined, vectorNetwork)
    const reachX = reach * Math.hypot(matrix[0], matrix[1])
    const reachY = reach * Math.hypot(matrix[3], matrix[4])
    bounds = unionVisualBounds(bounds, {
      minX: own.minX - reachX,
      minY: own.minY - reachY,
      maxX: own.maxX + reachX,
      maxY: own.maxY + reachY
    })
  }
  return bounds
}

/**
 * The matrix taking a region's rectangle, wherever its transform puts it, to the unit square; null
 * for one its transform flattens, whose corners fall together.
 */
function toRegionSquare({ vertices }: VectorNetwork): Mat3 | null {
  if (vertices.length < 4) return null
  const [origin, alongX, , alongY] = vertices
  return Matrix.invert([
    alongX.x - origin.x,
    alongY.x - origin.x,
    origin.x,
    alongX.y - origin.y,
    alongY.y - origin.y,
    origin.y,
    0,
    0,
    1
  ])
}

/** Rounding a mask's region to its drawing, as exporters do, cuts off nothing that shows. */
const REGION_TOLERANCE = 0.1

/**
 * A mask's region as a clip of its drawing, or null when nothing both would draw reaches past it,
 * as is usual: Figma leaves the region out, so it is only a layer where it changes the picture.
 * Text has no bounds until it is laid out, so it counts as reaching anywhere.
 */
function cuttingRegion(
  { mask, paths, hasText }: MaskedElement,
  content: SVGVectorizeResult,
  viewport: SVGViewportMapping
): VectorizedClip | null {
  if (!mask.region) return null
  const networks = hasText ? [] : paths.map((path) => path.vectorNetwork)
  const [region] = vectorizeClips([mask.region], viewport, networks, new WeakMap())
  const matrix = region.shapes.length > 0 ? toRegionSquare(region.shapes[0].network) : null
  if (!matrix) return null
  const maskHasText = content.texts.some(isSVGPathShown)
  if (hasText && maskHasText) return region
  const masked = hasText ? null : drawnBounds(paths, matrix)
  const masking = maskHasText ? null : drawnBounds(content.paths.filter(isSVGPathShown), matrix)
  const shown = masked && masking ? intersectVisualBounds(masked, masking) : (masked ?? masking)
  if (!shown) return null
  const marginX = REGION_TOLERANCE * Math.hypot(matrix[0], matrix[1])
  const marginY = REGION_TOLERANCE * Math.hypot(matrix[3], matrix[4])
  const inside =
    shown.minX >= -marginX &&
    shown.minY >= -marginY &&
    shown.maxX <= 1 + marginX &&
    shown.maxY <= 1 + marginY
  return inside ? null : region
}

function paintColors(paint: Fill): Color[] {
  return paint.gradientStops?.map((stop) => stop.color) ?? [paint.color]
}

function isWhite({ r, g, b }: Color): boolean {
  return r === 1 && g === 1 && b === 1
}

/**
 * Whether a luminance mask draws only in white, some of it translucent. White is as bright as it
 * is opaque, so such a mask is its alpha mask. The canvas, as Figma, counts the opacity of a
 * luminance mask twice, which would show a quarter of what half-opaque white shows in SVG.
 */
function isTranslucentWhite(content: SVGVectorizeResult): boolean {
  const paths = content.paths.filter(isSVGPathShown)
  const texts = content.texts.filter(isSVGPathShown)
  if (paths.some((path) => path.tint.length > 0)) return false
  const paints = [
    ...paths.flatMap((path) => [...path.fills, ...path.strokes]),
    ...texts.flatMap((text) =>
      text.pieces.flatMap((piece) => piece.runs.flatMap((run) => run.fills))
    )
  ]
  if (!paints.every((paint) => paintColors(paint).every(isWhite))) return false
  const elements = [...paths, ...texts].flatMap((drawn) => drawn.elements)
  return (
    content.masks.size > 0 ||
    elements.some((element) => element.opacity < 1) ||
    paints.some((paint) => paint.opacity < 1 || paintColors(paint).some((color) => color.a < 1))
  )
}

/**
 * The mask around each masked element, by the element's `key`, drawn through `viewport`, or over
 * the box of the element's shapes for one in fractions of it. A mask that draws nothing is left
 * out, as Figma leaves it out, and so is one that needs the box of an element that has none.
 */
export function vectorizeMasks(
  paths: readonly VectorizedPath[],
  texts: ReadonlyArray<{ elements: SVGElementLayer[] }>,
  viewport: SVGViewportMapping,
  draw: DrawMask
): ReadonlyMap<number, VectorizedMask> {
  const masks = new Map<number, VectorizedMask>()
  for (const masked of maskedElements(paths, texts)) {
    const { key, mask } = masked
    const networks = masked.hasText ? [] : masked.paths.map((path) => path.vectorNetwork)
    const inBox = mask.contentUnits === 'objectBoundingBox'
    const box = inBox ? objectBoxMatrix(networks, mask.space, viewport) : null
    if (inBox && !box) continue
    const content = draw(mask, box ? boxViewport(box) : viewport)
    if (content.paths.length === 0 && content.texts.length === 0) continue
    masks.set(key, {
      ...content,
      type: mask.type === 'LUMINANCE' && isTranslucentWhite(content) ? 'ALPHA' : mask.type,
      visible: mask.visible,
      region: cuttingRegion(masked, content, viewport)
    })
  }
  return masks
}
