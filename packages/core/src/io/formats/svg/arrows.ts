import type { SceneNode, StrokeCap, VectorNetwork } from '@open-pencil/scene-graph'
import {
  arrowLinesSegments,
  circleCapRadius,
  collectArrowEndpoints,
  diamondCapPoints,
  equilateralArrowPoints,
  hasTrimmedShaft,
  squareCapPoints,
  trimArrowShafts,
  triangleCapPoints,
  type ArrowEndpoint,
  type PlainEndCap
} from '@open-pencil/scene-graph/arrow-caps'
import { drawsStroke } from '@open-pencil/scene-graph/geometry'
import { isDrawnPaint } from '@open-pencil/scene-graph/paints'
import { addOpenSegmentsToPath, svgPathSink, type PathSink } from '@open-pencil/scene-graph/paths'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { dashCycle, strokeEndCaps } from '#core/canvas/strokes/draw'

import { fittedDashData } from './dashes'
import type { SVGExportContext } from './defs'
import { svg, type SVGNode } from './node'
import { round } from './paths'

type Attrs = Record<string, string | number | undefined>

/** Which of a network's segments to draw: all of them, or those no region encloses. */
type SegmentsOf = (network: VectorNetwork) => VectorNetwork['segments']

const allSegments: SegmentsOf = (network) => network.segments

/**
 * Open segments of a vector network as the canvas strokes them: corners rounded by the layer's
 * corner radius, and, under `stroke`, the line pulled back from each triangle or equilateral head.
 * The whole network is trimmed before `segmentsOf` picks from it, so only its own open ends are.
 * With `fitDashes`, a dashed stroke's dashes are laid out here, as Figma writes them.
 */
function openStrokePath(
  node: Pick<SceneNode, 'cornerRadius' | 'strokeCap'>,
  network: VectorNetwork,
  stroke: { weight: number; cap?: StrokeCap; align: string; dashPattern?: number[] } | undefined,
  segmentsOf: SegmentsOf,
  fitDashes: boolean
): string {
  const cap = stroke?.cap ?? node.strokeCap
  const trimmed =
    stroke?.align === 'CENTER' && hasTrimmedShaft(network, cap)
      ? trimArrowShafts(network, cap, stroke.weight)
      : network
  const segments = segmentsOf(trimmed)
  const write = (sink: PathSink) =>
    addOpenSegmentsToPath(sink, segments, trimmed.vertices, node.cornerRadius)
  const dashes = dashCycle(stroke?.dashPattern)
  if (fitDashes && dashes.length > 0) return fittedDashData(write, dashes)
  const parts: string[] = []
  write(svgPathSink(parts))
  return parts.join('')
}

/** Stroke attributes cleared, for a fill drawn apart from its stroke. */
const NO_STROKE = {
  stroke: undefined,
  'stroke-width': undefined,
  'stroke-opacity': undefined,
  'stroke-linecap': undefined,
  'stroke-linejoin': undefined,
  'stroke-dasharray': undefined
}

/**
 * A network's open segments, chosen by `segmentsOf`, as the canvas draws them: corners rounded, and
 * the line pulled back under its heads, with any fill kept to the whole path. Under centred strokes
 * the dashes stay a `stroke-dasharray` on the one path, which a trim can then run along.
 */
export function openPathElements(
  node: Pick<SceneNode, 'type' | 'cornerRadius' | 'strokeCap' | 'strokes'>,
  network: VectorNetwork,
  common: Attrs,
  ctx: StrokeContext,
  segmentsOf: SegmentsOf = allSegments
): SVGNode[] {
  const stroke = node.strokes.find((stroke) => isDrawnPaint(stroke) && drawsStroke(node, stroke))
  const fitDashes = !ctx.centredStrokes
  const d = openStrokePath(node, network, stroke, segmentsOf, fitDashes)
  const whole = openStrokePath(node, network, undefined, segmentsOf, fitDashes)
  if (d === whole) return [svg('path', { d, ...common })]
  // Fitted dashes are pieces of their own, so the stroke draws each whole.
  const dashes = fitDashes ? { 'stroke-dasharray': undefined } : {}
  const shaft = svg('path', { d, ...common, fill: 'none', ...dashes })
  if (common.fill === 'none') return [shaft]
  return [svg('path', { d: whole, ...common, ...NO_STROKE }), shaft]
}

function polygonData(points: readonly Vector[]): string {
  const commands = points.map(({ x, y }, index) => `${index ? 'L' : 'M'}${round(x)} ${round(y)}`)
  return `${commands.join('')}Z`
}

/**
 * A head on an open end, in the stroke's colour as `strokeAttrs` gives it: a line arrow stroked at
 * the line's weight with round ends, the others filled.
 */
function headElement(
  { x, y, angle, cap }: ArrowEndpoint,
  weight: number,
  strokeAttrs: Attrs
): SVGNode {
  const color = strokeAttrs.stroke
  const opacity = strokeAttrs['stroke-opacity']
  const filled = (points: readonly Vector[]) =>
    svg('path', { d: polygonData(points), fill: color, 'fill-opacity': opacity })
  switch (cap) {
    case 'ARROW_LINES': {
      // One path, so the wings meet in a round join rather than overlapping at the tip.
      const [first, second] = arrowLinesSegments(x, y, angle, weight)
      const point = ({ x: px, y: py }: Vector) => `${round(px)} ${round(py)}`
      return svg('path', {
        d: `M${point(first.to)}L${point(first.from)}L${point(second.to)}`,
        fill: 'none',
        stroke: color,
        'stroke-opacity': opacity,
        'stroke-width': round(weight),
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round'
      })
    }
    case 'CIRCLE_FILLED':
      return svg('circle', {
        cx: round(x),
        cy: round(y),
        r: round(circleCapRadius(weight)),
        fill: color,
        'fill-opacity': opacity
      })
    case 'ARROW_EQUILATERAL':
      return filled(equilateralArrowPoints(x, y, angle, weight))
    case 'TRIANGLE_FILLED':
      return filled(triangleCapPoints(x, y, angle, weight))
  }
  return filled(diamondCapPoints(x, y, angle, weight))
}

/** The arrow heads a stroke puts on `network`'s open ends, or none without a visible stroke. */
export function arrowHeadElements(
  node: Pick<SceneNode, 'strokeCap'>,
  network: VectorNetwork,
  stroke: { weight: number; cap?: StrokeCap } | undefined,
  strokeAttrs: Attrs
): SVGNode[] {
  if (!stroke || !strokeAttrs.stroke || strokeAttrs.stroke === 'none') return []
  return collectArrowEndpoints(network, stroke.cap ?? node.strokeCap).map((endpoint) =>
    headElement(endpoint, stroke.weight, strokeAttrs)
  )
}

type CappedLayer = Pick<SceneNode, 'type' | 'strokeCap' | 'strokes' | 'vectorNetwork'>
type StrokeContext = Pick<SVGExportContext, 'centredStrokes'>

/**
 * The caps a vector's first stroke that draws gives its ends one by one, or null when one cap
 * serves them all, as it does for a trimmed path.
 */
function layerEndCaps(node: CappedLayer, ctx: StrokeContext) {
  const network = node.vectorNetwork
  if (!network || ctx.centredStrokes) return null
  const stroke = node.strokes.find((item) => isDrawnPaint(item) && drawsStroke(node, item))
  if (!stroke) return null
  const caps = strokeEndCaps(network, stroke, node.strokeCap)
  return (
    caps && {
      caps,
      weight: stroke.weight,
      dashed: dashCycle(stroke.dashPattern).length > 0,
      // A gradient or image can be translucent in places, and a colour can be on its own.
      opaque: stroke.type === 'SOLID' && stroke.color.a >= 1
    }
  )
}

/** `attrs` with the line stopping flat where `endCapElements` draws each end's own cap. */
export function withFlatEnds(node: CappedLayer, attrs: Attrs, ctx: StrokeContext): Attrs {
  return layerEndCaps(node, ctx) ? { ...attrs, 'stroke-linecap': undefined } : attrs
}

/**
 * A cap's outline. One that `overlaps` reaches back over the line's end as well, a whole circle or
 * square on it, so no seam shows where they meet; under a translucent stroke drawn without a group
 * that would paint the overlap twice, and on a dashed one it could reach past a short end dash.
 */
function endCapData({ x, y, angle, cap }: PlainEndCap, weight: number, overlaps: boolean): string {
  const half = weight / 2
  const back = overlaps
    ? { x: x - half * Math.cos(angle), y: y - half * Math.sin(angle) }
    : { x, y }
  const [from, , , to] = squareCapPoints(back.x, back.y, angle, weight)
  if (cap === 'SQUARE') {
    const far = squareCapPoints(x, y, angle, weight)
    return polygonData([from, far[1], far[2], to])
  }
  const radius = round(half)
  const arc = (point: Vector) => `A${radius} ${radius} 0 0 1 ${round(point.x)} ${round(point.y)}`
  // Across the end between the square's corners on the line, and back round for a whole circle.
  const [start, end] = overlaps
    ? squareCapPoints(x, y, angle, weight).filter((_, index) => index === 0 || index === 3)
    : [from, to]
  return `M${round(start.x)} ${round(start.y)}${arc(end)}${overlaps ? arc(start) : ''}Z`
}

/** The round and square caps on a vector's ends when they differ from one another. */
export function endCapElements(
  node: CappedLayer,
  strokeAttrs: Attrs,
  ctx: StrokeContext
): SVGNode[] {
  if (!strokeAttrs.stroke || strokeAttrs.stroke === 'none') return []
  const own = layerEndCaps(node, ctx)
  if (!own) return []
  const overlaps = own.opaque && strokeAttrs['stroke-opacity'] === undefined && !own.dashed
  return own.caps.map((cap) =>
    svg('path', {
      d: endCapData(cap, own.weight, overlaps),
      fill: strokeAttrs.stroke,
      'fill-opacity': strokeAttrs['stroke-opacity']
    })
  )
}

/** The heads a vector's first stroke that draws puts on its open ends. */
export function vectorArrowHeads(
  node: Pick<SceneNode, 'type' | 'strokeCap' | 'strokes'>,
  network: VectorNetwork,
  strokeAttrs: Attrs
): SVGNode[] {
  const stroke = node.strokes.find((stroke) => isDrawnPaint(stroke) && drawsStroke(node, stroke))
  return arrowHeadElements(node, network, stroke, strokeAttrs)
}
