import type { Canvas, EmbindEnumEntity, Paint, Path } from '@open-pencil/canvaskit'
import type {
  BlendMode,
  SceneGraph,
  SceneNode,
  Stroke,
  StrokeCap,
  VectorNetwork
} from '@open-pencil/scene-graph'
import {
  arrowLinesSegments,
  circleCapRadius,
  diamondCapPoints,
  equilateralArrowPoints,
  ownEndCaps,
  squareCapPoints,
  triangleCapPoints
} from '@open-pencil/scene-graph/arrow-caps'
import type { ArrowEndpoint, ArrowWing, PlainEndCap } from '@open-pencil/scene-graph/arrow-caps'
import {
  fittedCornerRadii,
  nodeCornerRadii,
  nodeHasSmoothCorners
} from '@open-pencil/scene-graph/corners'
import { drawsStroke, strokeAlignShare } from '@open-pencil/scene-graph/geometry'
import { drawnImageHash } from '@open-pencil/scene-graph/images'
import type { PathTrim } from '@open-pencil/scene-graph/motion'
import { isFigmaShaderPaint } from '@open-pencil/scene-graph/paints'
import type { Color, Vector } from '@open-pencil/scene-graph/primitives'

import { setPaintBlendMode } from '#core/canvas/blend/modes'
import {
  applyGradientFill,
  applyImageFill,
  applyPatternStroke,
  clearFillShader,
  clearStrokeShader
} from '#core/canvas/fills/paint'
import { drawnColor } from '#core/canvas/renderer/colors'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import {
  clipNodeShape,
  drawOutline,
  makeShapeWithTextDetailsPath,
  withNodeOutline
} from '#core/canvas/shapes'

export function getStrokeCapEntity(r: SkiaRenderer, cap: string | undefined): EmbindEnumEntity {
  switch (cap) {
    case 'ROUND':
      return r.ck.StrokeCap.Round
    case 'SQUARE':
      return r.ck.StrokeCap.Square
    default:
      return r.ck.StrokeCap.Butt
  }
}

export function getStrokeJoinEntity(r: SkiaRenderer, join: string | undefined): EmbindEnumEntity {
  switch (join) {
    case 'ROUND':
      return r.ck.StrokeJoin.Round
    case 'BEVEL':
      return r.ck.StrokeJoin.Bevel
    default:
      return r.ck.StrokeJoin.Miter
  }
}

/**
 * A stroke's dash pattern as Figma reads it: lengths of zero dropped, so `[0, 10]` dashes as
 * `[10]`, and none when the rest are all zero, negative, or not finite, for a solid line. Skia reads
 * lengths as 32-bit floats, in which a tiny one is zero and a huge sum is infinite. An odd number
 * of lengths alternates dash and gap through two rounds of the cycle.
 */
export function dashCycle(dash: readonly number[] | undefined): number[] {
  if (!dash) return []
  const cycle = dash.filter((length) => length !== 0)
  const pattern = paired(cycle)
  const period = pattern.reduce((sum, length) => Math.fround(sum + Math.fround(length)), 0)
  if (!Number.isFinite(period) || period <= 0 || cycle.some((length) => length < 0)) return []
  return cycle
}

/** `cycle` with a gap for every dash, an odd one run twice. */
function paired(cycle: number[]): number[] {
  return cycle.length % 2 === 0 ? cycle : [...cycle, ...cycle]
}

/** A stroke's dashes as CanvasKit takes them, a pair for every dash, or none for a solid line. */
export function normalizeDashPattern(dash: readonly number[] | undefined): number[] {
  return paired(dashCycle(dash))
}

/**
 * The round and square caps `stroke` puts on `network`'s ends one by one, over a line stroked
 * flat, or null when the stroke's own cap draws them all.
 */
export function strokeEndCaps(
  network: VectorNetwork,
  stroke: Stroke,
  layerCap: StrokeCap
): PlainEndCap[] | null {
  const dashed = normalizeDashPattern(stroke.dashPattern).length > 0
  return ownEndCaps(network, stroke.cap ?? layerCap, dashed)
}

/** How far a stroke's middle lies inside the shape it outlines. */
function strokeInset(stroke: Stroke): number {
  return (0.5 - strokeAlignShare(stroke.align)) * stroke.weight
}

export function drawDashedRRectWithSolidCorners(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  stroke: Stroke,
  color: Color,
  dashPhase = 0
): void {
  const dash = normalizeDashPattern(stroke.dashPattern)
  const inset = strokeInset(stroke)
  const left = inset
  const top = inset
  const right = node.width - inset
  const bottom = node.height - inset
  const [tl, tr, br, bl] = nodeCornerRadii(node)
  const inside = (radius: number) => Math.max(0, radius - inset)
  // Inset corners can ask for more than the inset sides hold, as they round less than those shrink.
  const [topLeft, topRight, bottomRight, bottomLeft] = fittedCornerRadii(
    right - left,
    bottom - top,
    [inside(tl), inside(tr), inside(br), inside(bl)]
  )

  r.strokePaint.setColorComponents(color.r, color.g, color.b, color.a)
  r.strokePaint.setStrokeWidth(stroke.weight)
  r.strokePaint.setAlphaf(stroke.opacity)
  r.strokePaint.setStrokeCap(r.ck.StrokeCap.Butt)
  r.strokePaint.setStrokeJoin(getStrokeJoinEntity(r, stroke.join ?? node.strokeJoin))
  r.strokePaint.setStrokeMiter(node.strokeMiterLimit)
  r.strokePaint.setPathEffect(null)

  canvas.drawArc(
    r.ck.LTRBRect(left, top, left + topLeft * 2, top + topLeft * 2),
    180,
    90,
    false,
    r.strokePaint
  )
  canvas.drawArc(
    r.ck.LTRBRect(right - topRight * 2, top, right, top + topRight * 2),
    270,
    90,
    false,
    r.strokePaint
  )
  canvas.drawArc(
    r.ck.LTRBRect(right - bottomRight * 2, bottom - bottomRight * 2, right, bottom),
    0,
    90,
    false,
    r.strokePaint
  )
  canvas.drawArc(
    r.ck.LTRBRect(left, bottom - bottomLeft * 2, left + bottomLeft * 2, bottom),
    90,
    90,
    false,
    r.strokePaint
  )

  withStrokeDash(r, dash, dashPhase, () => {
    canvas.drawLine(left + topLeft, top, right - topRight, top, r.strokePaint)
    canvas.drawLine(right, top + topRight, right, bottom - bottomRight, r.strokePaint)
    canvas.drawLine(right - bottomRight, bottom, left + bottomLeft, bottom, r.strokePaint)
    canvas.drawLine(left, bottom - bottomLeft, left, top + topLeft, r.strokePaint)
  })
}

/** The outline a polygonal head fills: a triangle, an equilateral arrow, or a diamond. */
function polygonPath(r: SkiaRenderer, points: readonly Vector[]): Path {
  const builder = new r.ck.PathBuilder()
  points.forEach((point, index) =>
    index === 0 ? builder.moveTo(point.x, point.y) : builder.lineTo(point.x, point.y)
  )
  builder.close()
  return builder.detachAndDelete()
}

/** The corners of each head drawn as a polygon, from its tip, direction, and weight. */
const POLYGON_HEADS = {
  ARROW_EQUILATERAL: equilateralArrowPoints,
  TRIANGLE_FILLED: triangleCapPoints,
  DIAMOND_FILLED: diamondCapPoints
} satisfies Record<string, (x: number, y: number, angle: number, weight: number) => Vector[]>

/**
 * The filled outline of the head at `endpoint`. A line arrow's wings are one stroked path, so they
 * meet in a round join rather than overlapping at the tip.
 */
export function arrowHeadPath(
  r: SkiaRenderer,
  endpoint: ArrowEndpoint,
  weight: number
): Path | null {
  const { x, y, angle, cap } = endpoint
  if (cap === 'ARROW_LINES') {
    const [first, second] = arrowLinesSegments(x, y, angle, weight)
    const builder = new r.ck.PathBuilder()
    builder.moveTo(first.to.x, first.to.y)
    builder.lineTo(first.from.x, first.from.y)
    builder.lineTo(second.to.x, second.to.y)
    const wings = builder.detachAndDelete()
    const outline = wings.makeStroked({
      width: weight,
      cap: r.ck.StrokeCap.Round,
      join: r.ck.StrokeJoin.Round
    })
    wings.delete()
    return outline
  }
  if (cap === 'CIRCLE_FILLED') {
    const builder = new r.ck.PathBuilder()
    builder.addCircle(x, y, circleCapRadius(weight))
    return builder.detachAndDelete()
  }
  return polygonPath(r, POLYGON_HEADS[cap](x, y, angle, weight))
}

/** The area a round or square cap adds past the end of a line stroked flat. */
export function endCapPath(
  r: SkiaRenderer,
  { x, y, angle, cap }: PlainEndCap,
  weight: number
): Path {
  if (cap === 'SQUARE') return polygonPath(r, squareCapPoints(x, y, angle, weight))
  const radius = weight / 2
  const box = r.ck.LTRBRect(x - radius, y - radius, x + radius, y + radius)
  const builder = new r.ck.PathBuilder()
  builder.arcToOval(box, (angle * 180) / Math.PI - 90, 180, true)
  builder.close()
  return builder.detachAndDelete()
}

/**
 * Draws arrow heads at open path endpoints in the stroke's color. The shaft
 * is expected to be drawn separately; heads overlay its terminal segment.
 */
export function drawArrowHeads(
  r: SkiaRenderer,
  canvas: Canvas,
  endpoints: ArrowEndpoint[],
  weight: number,
  color: Color,
  opacity: number
): void {
  for (const endpoint of endpoints) {
    const { x, y, angle } = endpoint
    switch (endpoint.cap) {
      case 'ARROW_LINES':
        r.strokePaint.setColorComponents(color.r, color.g, color.b, color.a)
        r.strokePaint.setAlphaf(opacity)
        r.strokePaint.setStrokeWidth(weight)
        // One path, so the wings meet in a round join rather than overlapping at the tip.
        r.strokePaint.setStrokeCap(r.ck.StrokeCap.Round)
        r.strokePaint.setStrokeJoin(r.ck.StrokeJoin.Round)
        r.strokePaint.setPathEffect(null)
        strokeWings(r, canvas, arrowLinesSegments(x, y, angle, weight))
        break
      case 'CIRCLE_FILLED':
        setHeadPaint(r, color, opacity)
        canvas.drawCircle(x, y, circleCapRadius(weight), r.fillPaint)
        break
      case 'ARROW_EQUILATERAL':
        fillHead(r, canvas, equilateralArrowPoints(x, y, angle, weight), color, opacity)
        break
      case 'TRIANGLE_FILLED':
        fillHead(r, canvas, triangleCapPoints(x, y, angle, weight), color, opacity)
        break
      case 'DIAMOND_FILLED':
        fillHead(r, canvas, diamondCapPoints(x, y, angle, weight), color, opacity)
        break
    }
  }
}

function strokeWings(r: SkiaRenderer, canvas: Canvas, [first, second]: [ArrowWing, ArrowWing]) {
  const builder = new r.ck.PathBuilder()
  builder.moveTo(first.to.x, first.to.y)
  builder.lineTo(first.from.x, first.from.y)
  builder.lineTo(second.to.x, second.to.y)
  const path = builder.detachAndDelete()
  canvas.drawPath(path, r.strokePaint)
  path.delete()
}

function setHeadPaint(r: SkiaRenderer, color: Color, opacity: number) {
  r.fillPaint.setColorComponents(color.r, color.g, color.b, color.a)
  r.fillPaint.setAlphaf(opacity)
}

/** Fills a head outlined by `points` in the stroke's colour. */
function fillHead(
  r: SkiaRenderer,
  canvas: Canvas,
  points: readonly Vector[],
  color: Color,
  opacity: number
) {
  const path = polygonPath(r, points)
  setHeadPaint(r, color, opacity)
  canvas.drawPath(path, r.fillPaint)
  path.delete()
}

/**
 * A gradient, image or pattern stroke paints through a shader, the way the same paint does as a
 * fill.
 * Both paints get it: a vector stroke's outline and an arrowhead are filled shapes drawn with
 * `fillPaint`, so the shader has to be on whichever paint the draw helper reaches for.
 * Returns whether the stroke draws: a solid one paints through the paint's color, while a gradient
 * CanvasKit cannot build, as for a transform that holds no numbers, an image not yet decoded, or a
 * shader paint is skipped rather than drawn in that color, the way a fill is.
 */
export function applyStrokeShader(
  r: SkiaRenderer,
  stroke: Stroke,
  node: SceneNode,
  graph: SceneGraph
): boolean {
  clearStrokeShader(r)
  clearFillShader(r)
  if (stroke.type.startsWith('GRADIENT') && stroke.gradientStops && stroke.gradientTransform) {
    let built = true
    for (const paint of [r.strokePaint, r.fillPaint]) {
      built = applyGradientFill(r, stroke, node, graph, paint) && built
    }
    return built
  }
  if (drawnImageHash(stroke)) {
    let applied = true
    for (const paint of [r.strokePaint, r.fillPaint]) {
      applied = applyImageFill(r, stroke, node, graph, paint, stroke) && applied
    }
    return applied
  }
  if (stroke.type === 'PATTERN') {
    applyPatternStroke(r, stroke, node, graph)
  }
  return !isFigmaShaderPaint(stroke)
}

export function setStrokeBlendMode(r: SkiaRenderer, mode: BlendMode | undefined): void {
  setPaintBlendMode(r, r.strokePaint, mode)
  setPaintBlendMode(r, r.fillPaint, mode)
}

/**
 * Every stroke a node draws passes through here, so a gradient or image stroke gets its shader
 * here rather than in each draw helper, with its blend mode, and the shader, blend mode, and any
 * dash are cleared before the next stroke: the paints are shared, and a node must not inherit
 * what the previous one set.
 */
export function forVisibleStrokes(
  r: SkiaRenderer,
  node: SceneNode,
  graph: SceneGraph,
  draw: (stroke: Stroke, color: Color) => void
): void {
  for (const stroke of node.strokes) {
    // Skia would stroke a zero weight as a hairline.
    if (!drawsStroke(node, stroke)) continue
    const draws = applyStrokeShader(r, stroke, node, graph)
    setStrokeBlendMode(r, stroke.blendMode)
    try {
      if (draws) draw(stroke, drawnColor(stroke.color, graph))
    } finally {
      clearStrokeShader(r)
      clearFillShader(r)
      r.strokePaint.setPathEffect(null)
      setStrokeBlendMode(r, 'NORMAL')
    }
  }
}

/**
 * Draws with `dash` set on the stroke paint, then clears it and frees the effect: the paint keeps
 * its own reference, and the handle is native memory the garbage collector never reclaims.
 */
export function withStrokeDash(
  r: SkiaRenderer,
  dash: readonly number[],
  phase: number,
  draw: () => void
): void {
  if (dash.length === 0) {
    r.strokePaint.setPathEffect(null)
    draw()
    return
  }
  const effect = r.ck.PathEffect.MakeDash([...dash], phase)
  r.strokePaint.setPathEffect(effect)
  try {
    draw()
  } finally {
    r.strokePaint.setPathEffect(null)
    effect.delete()
  }
}

/** Leaves any shader in place: a shaded stroke's color is unused, but its alpha still applies. */
export function configureStrokePaint(
  r: SkiaRenderer,
  node: SceneNode,
  stroke: Stroke,
  color: Color
): void {
  r.strokePaint.setColorComponents(color.r, color.g, color.b, color.a)
  r.strokePaint.setStrokeWidth(stroke.weight)
  r.strokePaint.setAlphaf(stroke.opacity)
  r.strokePaint.setStrokeCap(getStrokeCapEntity(r, stroke.cap ?? node.strokeCap))
  r.strokePaint.setStrokeJoin(getStrokeJoinEntity(r, stroke.join ?? node.strokeJoin))
  r.strokePaint.setStrokeMiter(node.strokeMiterLimit)
}

export function drawStyledRRectStroke(
  r: SkiaRenderer,
  canvas: Canvas,
  rrect: Float32Array,
  node: SceneNode,
  stroke: Stroke,
  color: Color,
  dashPhase = 0
): void {
  const dash = normalizeDashPattern(stroke.dashPattern)
  configureStrokePaint(r, node, stroke, color)
  withStrokeDash(r, dash, dashPhase, () => drawRRectStrokeWithAlign(r, canvas, rrect, node, stroke))
}

/** Strokes a layer's outline, or a vector's own paths, open ones included. */
export function drawNodeStroke(r: SkiaRenderer, canvas: Canvas, node: SceneNode): void {
  strokeNodeShape(r, canvas, node, r.strokePaint)
}

export function drawStrokeWithAlign(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  align: 'INSIDE' | 'CENTER' | 'OUTSIDE'
): void {
  if (align === 'INSIDE') {
    canvas.save()
    r.clipNodeShape(canvas, node)
    const origWidth = r.strokePaint.getStrokeWidth()
    r.strokePaint.setStrokeWidth(origWidth * 2)
    r.drawNodeStroke(canvas, node)
    r.strokePaint.setStrokeWidth(origWidth)
    canvas.restore()
  } else if (align === 'OUTSIDE') {
    canvas.save()
    // Everything but the shape: the stroke at double weight then shows only its outer half.
    clipNodeShape(r, canvas, node, r.ck.ClipOp.Difference)
    const origWidth = r.strokePaint.getStrokeWidth()
    r.strokePaint.setStrokeWidth(origWidth * 2)
    r.drawNodeStroke(canvas, node)
    r.strokePaint.setStrokeWidth(origWidth)
    canvas.restore()
  } else {
    r.drawNodeStroke(canvas, node)
  }
  // Inner lines, such as a database's front rim, lie inside the outline: they keep the stroke's
  // own weight whatever its alignment, and end where the outline does.
  const details = makeShapeWithTextDetailsPath(r, node)
  if (details) {
    canvas.save()
    r.clipNodeShape(canvas, node)
    canvas.drawPath(details, r.strokePaint)
    canvas.restore()
    details.delete()
  }
}

export function drawRRectStrokeWithAlign(
  r: SkiaRenderer,
  canvas: Canvas,
  rrect: Float32Array,
  node: SceneNode,
  stroke: Stroke
): void {
  if (nodeHasSmoothCorners(node)) {
    drawStrokeWithAlign(r, canvas, node, stroke.align)
    return
  }

  if (stroke.align === 'INSIDE') {
    canvas.save()
    canvas.clipRRect(rrect, r.ck.ClipOp.Intersect, true)
    r.strokePaint.setStrokeWidth(stroke.weight * 2)
    canvas.drawRRect(rrect, r.strokePaint)
    r.strokePaint.setStrokeWidth(stroke.weight)
    canvas.restore()
  } else if (stroke.align === 'OUTSIDE') {
    canvas.save()
    canvas.clipRRect(rrect, r.ck.ClipOp.Difference, true)
    r.strokePaint.setStrokeWidth(stroke.weight * 2)
    canvas.drawRRect(rrect, r.strokePaint)
    r.strokePaint.setStrokeWidth(stroke.weight)
    canvas.restore()
  } else {
    canvas.drawRRect(rrect, r.strokePaint)
  }
}

/** Strokes a layer's outline with `paint`: a vector's own paths, open ones included, and a line. */
export function strokeNodeShape(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  paint: Paint
): void {
  if (node.type === 'VECTOR') {
    for (const path of r.getVectorPaths(node) ?? []) canvas.drawPath(path, paint)
  } else if (node.type === 'LINE') {
    canvas.drawLine(0, 0, node.width, node.height, paint)
  } else {
    withNodeOutline(r, node, (outline) => drawOutline(canvas, outline, paint))
  }
}

/**
 * The part of a vector's or line's path `trim` keeps, by fractions of the whole path's length:
 * from start to end, or, with the start past the end, everything but the part between them, as
 * Figma draws a trim that wraps round. Null when they meet and nothing is drawn.
 */
export function trimmedStrokePath(r: SkiaRenderer, node: SceneNode, trim: PathTrim): Path | null {
  const start = Math.min(1, Math.max(0, trim.start))
  const end = Math.min(1, Math.max(0, trim.end))
  if (start === end) return null
  const builder = new r.ck.PathBuilder()
  if (node.type === 'LINE') builder.moveTo(0, 0).lineTo(node.width, node.height)
  else for (const path of r.getVectorPaths(node) ?? []) builder.addPath(path)
  const whole = builder.detachAndDelete()
  // The whole path is kept as it is: Skia refuses to trim from 0 to 1.
  if (start === 0 && end === 1) return whole
  try {
    return start < end ? whole.makeTrimmed(start, end, false) : whole.makeTrimmed(end, start, true)
  } finally {
    whole.delete()
  }
}
