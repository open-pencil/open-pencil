import type { Fill, SceneNode, Stroke } from '@open-pencil/scene-graph'
import { gradientPoint } from '@open-pencil/scene-graph/gradient'

import { normalizeDashPattern } from '#core/canvas/strokes/draw'

import type {
  LottieDash,
  LottieFillRule,
  LottieGradientStops,
  LottieLineCap,
  LottieLineJoin,
  LottiePoint,
  LottieShape,
  LottieShapeTransform
} from './model'

/** A transform that leaves a group where it is, which every group ends with. */
export function identityShapeTransform(): LottieShapeTransform {
  return {
    ty: 'tr',
    a: { a: 0, k: [0, 0] },
    p: { a: 0, k: [0, 0] },
    s: { a: 0, k: [100, 100] },
    r: { a: 0, k: 0 },
    o: { a: 0, k: 100 }
  }
}

/** The paint kinds the exporter draws as a Lottie fill or stroke. */
export type DrawnPaintKind = 'solid' | 'gradient'

/** How a paint is drawn in Lottie: a colour or a gradient, or not at all. */
export function lottiePaintKind(paint: Fill): DrawnPaintKind | null {
  if (paint.type === 'SOLID') return 'solid'
  if (
    paint.type === 'GRADIENT_LINEAR' ||
    paint.type === 'GRADIENT_RADIAL' ||
    paint.type === 'GRADIENT_DIAMOND'
  )
    return 'gradient'
  return null
}

function gradientStops(paint: Fill): LottieGradientStops {
  const stops = paint.gradientStops ?? []
  const colors = stops.flatMap((stop) => [stop.position, stop.color.r, stop.color.g, stop.color.b])
  const translucent = stops.some((stop) => stop.color.a < 1)
  const alphas = translucent ? stops.flatMap((stop) => [stop.position, stop.color.a]) : []
  return { p: stops.length, k: { a: 0, k: [...colors, ...alphas] } }
}

/**
 * Where a gradient runs in the layer's box: a linear one from its start to its end, a radial one
 * from its centre to a point on its circle. A diamond draws as the radial one closest to it.
 */
function gradientGeometry(paint: Fill, node: SceneNode, offset: LottiePoint) {
  const t = paint.gradientTransform
  const at = (x: number, y: number) => {
    const point = t ? gradientPoint(t, { x, y }) : { x, y }
    return [point.x * node.width + offset[0], point.y * node.height + offset[1]]
  }
  const linear = paint.type === 'GRADIENT_LINEAR'
  return {
    t: linear ? (1 as const) : (2 as const),
    s: { a: 0 as const, k: linear ? at(0, 0.5) : at(0.5, 0.5) },
    e: { a: 0 as const, k: at(1, 0.5) }
  }
}

/** A paint filling the paths before it in its group. */
export function lottieFill(
  paint: Fill,
  node: SceneNode,
  rule: LottieFillRule,
  offset: LottiePoint
): LottieShape | null {
  const kind = lottiePaintKind(paint)
  if (kind === 'solid') {
    const { r, g, b, a } = paint.color
    return {
      ty: 'fl',
      c: { a: 0, k: [r, g, b] },
      o: { a: 0, k: paint.opacity * a * 100 },
      r: rule
    }
  }
  if (kind === 'gradient')
    return {
      ty: 'gf',
      o: { a: 0, k: paint.opacity * 100 },
      r: rule,
      ...gradientGeometry(paint, node, offset),
      g: gradientStops(paint)
    }
  return null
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
  const style = {
    w: { a: 0 as const, k: paint.weight },
    lc: LINE_CAPS[paint.cap ?? node.strokeCap] ?? 1,
    lj: LINE_JOINS[paint.join ?? node.strokeJoin] ?? 1,
    ml: node.strokeMiterLimit,
    ...(dashes(paint) && { d: dashes(paint) })
  }
  const kind = lottiePaintKind(paint)
  if (kind === 'solid') {
    const { r, g, b, a } = paint.color
    return {
      ty: 'st',
      c: { a: 0, k: [r, g, b] },
      o: { a: 0, k: paint.opacity * a * 100 },
      ...style
    }
  }
  if (kind === 'gradient')
    return {
      ty: 'gs',
      o: { a: 0, k: paint.opacity * 100 },
      ...gradientGeometry(paint, node, offset),
      g: gradientStops(paint),
      ...style
    }
  return null
}
