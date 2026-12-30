import type { Fill } from '@open-pencil/scene-graph'
import {
  computeAccurateBounds,
  computeBounds,
  intersectVisualBounds,
  rectToVisualBounds,
  unionVisualBounds,
  type VisualBounds
} from '@open-pencil/scene-graph/geometry'
import type { Color, Rect } from '@open-pencil/scene-graph/primitives'

import { isSVGPathShown } from '#core/icons/svg'
import type { SVGElementLayer, SVGMaskInfo } from '#core/icons/types'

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

export function unionPathBounds(paths: readonly Pick<VectorizedPath, 'vectorNetwork'>[]): Rect {
  const rects = paths
    .map((path) => computeAccurateBounds(path.vectorNetwork))
    .filter((bounds) => bounds.width > 0 && bounds.height > 0)
  return computeBounds(rects)
}

/** An element with a mask, and the paths and texts drawn in it. */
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
  for (const path of paths) for (const entry of enclosing(path.elements)) entry.paths.push(path)
  for (const text of texts) for (const entry of enclosing(text.elements)) entry.hasText = true
  return [...masked.values()]
}

/** The unit square over `box`, which content in fractions of a box is drawn through. */
function boxViewport({ x, y, width, height }: Rect): SVGViewportMapping {
  return {
    space: { x: 0, y: 0, width: 1, height: 1 },
    scaleX: width,
    scaleY: height,
    offsetX: x,
    offsetY: y,
    transform: null
  }
}

/** How far the shown paths draw, strokes included, or null when none does. */
function drawnBounds(paths: readonly VectorizedPath[]): VisualBounds | null {
  let bounds: VisualBounds | null = null
  for (const path of paths) {
    if (!isSVGPathShown(path)) continue
    const own = rectToVisualBounds(computeAccurateBounds(path.vectorNetwork))
    const reach = (path.strokes.at(0)?.weight ?? 0) / 2
    bounds = unionVisualBounds(bounds, {
      minX: own.minX - reach,
      minY: own.minY - reach,
      maxX: own.maxX + reach,
      maxY: own.maxY + reach
    })
  }
  return bounds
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
  viewport: SVGViewportMapping,
  box: Rect | null
): VectorizedClip | null {
  if (!mask.region) return null
  const [region] = vectorizeClips([mask.region], viewport, box, new WeakMap())
  if (region.shapes.length === 0) return null
  const limit = rectToVisualBounds(computeAccurateBounds(region.shapes[0].network))
  const masked = hasText ? null : drawnBounds(paths)
  const masking = content.texts.length > 0 ? null : drawnBounds(content.paths)
  const shown = masked && masking ? intersectVisualBounds(masked, masking) : (masked ?? masking)
  if (!shown) return null
  const inside =
    shown.minX >= limit.minX - REGION_TOLERANCE &&
    shown.minY >= limit.minY - REGION_TOLERANCE &&
    shown.maxX <= limit.maxX + REGION_TOLERANCE &&
    shown.maxY <= limit.maxY + REGION_TOLERANCE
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
function isTranslucentWhite({ paths, texts, masks }: SVGVectorizeResult): boolean {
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
    masks.size > 0 ||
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
    const { key, mask, hasText } = masked
    const bounds = hasText ? null : unionPathBounds(masked.paths)
    const box = bounds && bounds.width > 0 && bounds.height > 0 ? bounds : null
    const inBox = mask.contentUnits === 'objectBoundingBox'
    if (inBox && !box) continue
    const content = draw(mask, inBox && box ? boxViewport(box) : viewport)
    if (content.paths.length === 0 && content.texts.length === 0) continue
    masks.set(key, {
      ...content,
      type: mask.type === 'LUMINANCE' && isTranslucentWhite(content) ? 'ALPHA' : mask.type,
      visible: mask.visible,
      region: cuttingRegion(masked, content, viewport, box)
    })
  }
  return masks
}
