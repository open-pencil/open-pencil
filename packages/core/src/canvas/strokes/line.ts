import type { Canvas, Path } from '@open-pencil/canvaskit'
import type { SceneNode, Stroke, StrokeCap } from '@open-pencil/scene-graph'
import {
  collectArrowEndpoints,
  hasTrimmedShaft,
  lineStrokeEnds,
  trimArrowShafts,
  type ArrowEndpoint
} from '@open-pencil/scene-graph/arrow-caps'
import type { Color, Vector } from '@open-pencil/scene-graph/primitives'
import { straightNetwork } from '@open-pencil/scene-graph/vector-network'

import { unitedPath } from '#core/canvas/paths/union'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import {
  arrowHeadPath,
  configureStrokePaint,
  getStrokeCapEntity,
  normalizeDashPattern
} from '#core/canvas/strokes/draw'

import { sideDashSpans } from './sides'

/**
 * The path Figma strokes for a LINE, as a one-segment network its arrow heads follow, and the ends
 * of its shaft, which stops short of a triangle or equilateral head.
 */
export function lineStrokePath(node: SceneNode, weight: number, cap: StrokeCap) {
  const { start, end } = lineStrokeEnds(node.width, node.height, weight, cap)
  const network = straightNetwork(start, end)
  const [from, to] = (
    hasTrimmedShaft(network, cap) ? trimArrowShafts(network, cap, weight) : network
  ).vertices
  return { network, from, to }
}

/**
 * Strokes a LINE as Figma does: to one side of the line whatever the alignment, with its caps and
 * heads inside its length, and its dashes stretched to whole periods like a rectangle's side.
 */
export function drawLineStroke(
  r: SkiaRenderer,
  canvas: Canvas,
  node: SceneNode,
  stroke: Stroke,
  color: Color
): void {
  const cap = stroke.cap ?? node.strokeCap
  const { network, from, to } = lineStrokePath(node, stroke.weight, cap)
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  const pattern = normalizeDashPattern(stroke.dashPattern)
  const spans = pattern.length > 0 ? sideDashSpans(length, pattern) : [[0, length]]
  const at = (distance: number) => {
    const t = length > 0 ? distance / length : 0
    return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }
  }
  const heads = collectArrowEndpoints(network, cap)
  if (heads.length > 0) {
    fillLineOutline(
      r,
      canvas,
      lineOutline(
        r,
        spans.map(([s, e]) => [at(s), at(e)]),
        heads,
        stroke,
        cap
      ),
      stroke,
      color
    )
    return
  }
  configureStrokePaint(r, node, stroke, color)
  r.strokePaint.setPathEffect(null)
  for (const [start, end] of spans) {
    const [a, b] = [at(start), at(end)]
    canvas.drawLine(a.x, a.y, b.x, b.y, r.strokePaint)
  }
}

/**
 * A LINE's dashes and heads as one outline, as Figma gives it, so a translucent line is no darker
 * where it runs into a head.
 */
function lineOutline(
  r: SkiaRenderer,
  dashes: Array<[Vector, Vector]>,
  heads: ArrowEndpoint[],
  stroke: Stroke,
  cap: StrokeCap
): Path | null {
  const pieces: Path[] = []
  for (const [a, b] of dashes) {
    const builder = new r.ck.PathBuilder()
    builder.moveTo(a.x, a.y)
    builder.lineTo(b.x, b.y)
    const line = builder.detachAndDelete()
    const outline = line.makeStroked({ width: stroke.weight, cap: getStrokeCapEntity(r, cap) })
    line.delete()
    if (outline) pieces.push(outline)
  }
  for (const head of heads) {
    const outline = arrowHeadPath(r, head, stroke.weight)
    if (outline) pieces.push(outline)
  }
  if (pieces.length === 0) return null
  const joined = unitedPath(r, pieces)
  for (const piece of pieces) piece.delete()
  return joined
}

function fillLineOutline(
  r: SkiaRenderer,
  canvas: Canvas,
  outline: Path | null,
  stroke: Stroke,
  color: Color
): void {
  if (!outline) return
  r.fillPaint.setColorComponents(color.r, color.g, color.b, color.a)
  r.fillPaint.setAlphaf(stroke.opacity)
  canvas.drawPath(outline, r.fillPaint)
  outline.delete()
}

/** The weight and cap a LINE is stroked with: its first visible stroke's. */
function lineStroke(node: SceneNode): { weight: number; cap: StrokeCap } {
  const stroke = node.strokes.find((item) => item.visible)
  return { weight: stroke?.weight ?? 1, cap: stroke?.cap ?? node.strokeCap }
}

/**
 * A LINE as Flatten keeps it: the segment its stroke is drawn along, to one side and inside its
 * caps by half a weight each, so the stroke it keeps lies where it did (live-measured). A line
 * shorter than its weight reverses, as in Figma.
 */
export function makeLineSegmentPath(r: SkiaRenderer, node: SceneNode): Path {
  const { weight, cap } = lineStroke(node)
  const { start, end } = lineStrokeEnds(node.width, node.height, weight, cap, true)
  const segment = new r.ck.PathBuilder()
  segment.moveTo(start.x, start.y)
  segment.lineTo(end.x, end.y)
  return segment.detachAndDelete()
}

/**
 * The outline of a LINE's first visible stroke, as booleans take it: its shaft, its caps, and
 * its heads, without dashes.
 */
export function makeLineStrokeOutline(r: SkiaRenderer, node: SceneNode): Path | null {
  const { weight, cap } = lineStroke(node)
  const { network, from, to } = lineStrokePath(node, weight, cap)
  const shaft = new r.ck.PathBuilder()
  shaft.moveTo(from.x, from.y)
  shaft.lineTo(to.x, to.y)
  const source = shaft.detachAndDelete()
  const outline = source.makeStroked({ width: weight, cap: getStrokeCapEntity(r, cap) })
  source.delete()
  if (!outline) return null
  const builder = new r.ck.PathBuilder()
  builder.addPath(outline)
  outline.delete()
  for (const endpoint of collectArrowEndpoints(network, cap)) {
    const head = arrowHeadPath(r, endpoint, weight)
    if (!head) continue
    builder.addPath(head)
    head.delete()
  }
  return builder.detachAndDelete()
}
