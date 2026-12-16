import type { Fill, SceneNode, Stroke } from '@open-pencil/scene-graph'
import { gradientPoint, isGradientFill } from '@open-pencil/scene-graph/gradient'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'

import { normalizeDashPattern } from '#core/canvas/strokes/draw'

import type {
  LottieDash,
  LottieFillRule,
  LottieGradient,
  LottieGradientStops,
  LottieProperty,
  LottieLineCap,
  LottieLineJoin,
  LottiePoint,
  LottieShape,
  LottieShapeTransform
} from './model'
import { identityTransform } from './transform'

/** A transform that leaves a group where it is, which every group ends with. */
export function identityShapeTransform(): LottieShapeTransform {
  return { ty: 'tr', ...identityTransform() }
}

/** The paint kinds the exporter draws as a Lottie fill or stroke. */
export type DrawnPaintKind = 'solid' | 'gradient'

/** How a paint is drawn in Lottie: a colour or a gradient, or not at all; an angular gradient has none. */
export function lottiePaintKind(paint: Fill): DrawnPaintKind | null {
  if (paint.type === 'SOLID') return 'solid'
  if (isGradientFill(paint.type) && paint.type !== 'GRADIENT_ANGULAR') return 'gradient'
  return null
}

/** Whether a fill draws a picture: an image, or a video's poster frame. */
export function isImageFill(fill: Fill): boolean {
  return fill.type === 'IMAGE' || fill.type === 'VIDEO'
}

function gradientStops(paint: Fill): LottieGradientStops {
  const stops = paint.gradientStops ?? []
  const colors = stops.flatMap((stop) => [stop.position, stop.color.r, stop.color.g, stop.color.b])
  const translucent = stops.some((stop) => stop.color.a < 1)
  const alphas = translucent ? stops.flatMap((stop) => [stop.position, stop.color.a]) : []
  return { p: stops.length, k: { a: 0, k: [...colors, ...alphas] } }
}

/** Where a point of a gradient's own space, from 0 to 1 across, falls in the layer's box. */
function gradientAt(paint: Fill, node: SceneNode, offset: LottiePoint, x: number, y: number) {
  const t = paint.gradientTransform
  const point = t ? gradientPoint(t, { x, y }) : { x, y }
  return { x: point.x * node.width + offset[0], y: point.y * node.height + offset[1] }
}

/**
 * Where a gradient runs in the layer's box: a linear one from its start to its end, a radial one
 * from its centre to a point on its circle. A diamond draws as the radial one closest to it. A
 * radial one drawn in its own frame (`radialFrame`) is the unit circle there.
 */
function gradientGeometry(paint: Fill, node: SceneNode, offset: LottiePoint, framed: boolean) {
  const at = (x: number, y: number) => {
    const point = gradientAt(paint, node, offset, x, y)
    return [point.x, point.y]
  }
  const linear = paint.type === 'GRADIENT_LINEAR'
  if (!linear && framed)
    return { t: 2 as const, s: { a: 0 as const, k: [0, 0] }, e: { a: 0 as const, k: [1, 0] } }
  return {
    t: linear ? (1 as const) : (2 as const),
    s: { a: 0 as const, k: linear ? at(0, 0.5) : at(0.5, 0.5) },
    e: { a: 0 as const, k: at(1, 0.5) }
  }
}

/** How far apart two radii may be for a radial gradient to count as a circle. */
const CIRCLE_TOLERANCE = 1e-6

/**
 * The frame a radial or diamond gradient's ellipse is the unit circle of: its centre, the turn of
 * its longer axis, and both radii, as a matrix into the layer's box. Lottie draws only circular
 * gradients, so a group drawn in this frame paints the ellipse. Null for other paints.
 */
export function radialFrame(paint: Fill, node: SceneNode, offset: LottiePoint): Mat3 | null {
  if (paint.type !== 'GRADIENT_RADIAL' && paint.type !== 'GRADIENT_DIAMOND') return null
  const centre = gradientAt(paint, node, offset, 0.5, 0.5)
  const across = gradientAt(paint, node, offset, 1, 0.5)
  const down = gradientAt(paint, node, offset, 0.5, 1)
  // The axes of the circle's image, as columns, taken apart into a turn and two radii.
  const [a, c] = [across.x - centre.x, across.y - centre.y]
  const [b, d] = [down.x - centre.x, down.y - centre.y]
  const mean = Math.hypot((a + d) / 2, (c - b) / 2)
  const spread = Math.hypot((a - d) / 2, (c + b) / 2)
  const long = mean + spread
  // A reflected ellipse is the same ellipse: the circle reflects onto itself.
  const short = Math.abs(mean - spread)
  if (long === 0 || short === 0) return null
  const turn =
    long - short < CIRCLE_TOLERANCE * long
      ? 0
      : (Math.atan2((c - b) / 2, (a + d) / 2) + Math.atan2((c + b) / 2, (a - d) / 2)) / 2
  return Matrix.multiply(
    Matrix.translated(centre.x, centre.y),
    Matrix.rotated(turn),
    Matrix.scaled(long, short)
  )
}

/** Whether a radial frame stretches its circle: its radii differ. */
export function stretchesCircle(frame: Mat3): boolean {
  const [a, b, , c, d] = frame
  const long = Math.hypot(a, c)
  return Math.abs(long - Math.hypot(b, d)) > CIRCLE_TOLERANCE * long
}

/** What a fill and a stroke of `paint` share: a colour and its opacity, or a gradient. */
type LottiePaint =
  | { kind: 'solid'; c: LottieProperty<number[]>; o: LottieProperty<number> }
  | { kind: 'gradient'; gradient: LottieGradient }

function lottiePaint(
  paint: Fill,
  node: SceneNode,
  offset: LottiePoint,
  framed = false
): LottiePaint | null {
  const kind = lottiePaintKind(paint)
  if (kind === 'solid') {
    const { r, g, b, a } = paint.color
    return { kind, c: { a: 0, k: [r, g, b] }, o: { a: 0, k: paint.opacity * a * 100 } }
  }
  if (kind === 'gradient')
    return {
      kind,
      gradient: {
        o: { a: 0, k: paint.opacity * 100 },
        ...gradientGeometry(paint, node, offset, framed),
        g: gradientStops(paint)
      }
    }
  return null
}

/** A paint filling the paths before it in its group, which may be drawn in its radial frame. */
export function lottieFill(
  paint: Fill,
  node: SceneNode,
  rule: LottieFillRule,
  offset: LottiePoint,
  framed = false
): LottieShape | null {
  const drawn = lottiePaint(paint, node, offset, framed)
  if (!drawn) return null
  if (drawn.kind === 'solid') return { ty: 'fl', c: drawn.c, o: drawn.o, r: rule }
  return { ty: 'gf', ...drawn.gradient, r: rule }
}

const LINE_CAPS: Readonly<Partial<Record<string, LottieLineCap>>> = {
  NONE: 1,
  ROUND: 2,
  SQUARE: 3
}

const LINE_JOINS: Readonly<Record<string, LottieLineJoin>> = {
  MITER: 1,
  ROUND: 2,
  BEVEL: 3
}

/** Whether a stroke's cap is one Lottie draws: none, round or square, not an arrowhead. */
export function lottieDrawsCap(node: SceneNode, stroke: Stroke): boolean {
  return LINE_CAPS[stroke.cap ?? node.strokeCap] !== undefined
}

function dashes(stroke: Stroke): LottieDash[] | undefined {
  const pattern = normalizeDashPattern(stroke.dashPattern)
  if (pattern.length === 0) return undefined
  return pattern.map((length, index) => ({
    n: index % 2 === 0 ? 'd' : 'g',
    v: { a: 0, k: length }
  }))
}

/** A stroke along the paths before it in its group, centred on them as Lottie strokes are. */
export function lottieStroke(
  paint: Stroke,
  node: SceneNode,
  offset: LottiePoint
): LottieShape | null {
  const drawn = lottiePaint(paint, node, offset)
  if (!drawn) return null
  const d = dashes(paint)
  const style = {
    w: { a: 0 as const, k: paint.weight },
    lc: LINE_CAPS[paint.cap ?? node.strokeCap] ?? 1,
    lj: LINE_JOINS[paint.join ?? node.strokeJoin] ?? 1,
    ml: node.strokeMiterLimit,
    ...(d && { d })
  }
  if (drawn.kind === 'solid') return { ty: 'st', c: drawn.c, o: drawn.o, ...style }
  return { ty: 'gs', ...drawn.gradient, ...style }
}
