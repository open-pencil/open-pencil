import type { Path, PathBuilder } from '@open-pencil/canvaskit'
import type { Stroke } from '@open-pencil/scene-graph'
import type { ArrowEndpoint, PlainEndCap } from '@open-pencil/scene-graph/arrow-caps'

import { unitedPath } from '#core/canvas/paths/union'
import { appendVerb, forEachVerb } from '#core/canvas/paths/verbs'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'

import { arrowHeadPath, endCapPath } from './draw'
import { dashPath } from './outlined-dashes'

/**
 * A stroke whose ends may each take a cap of their own, over a line that then stops flat, and
 * whose arrow heads are part of its outline rather than drawn over it.
 */
export type CappedStroke = Stroke & {
  endCaps?: readonly PlainEndCap[]
  heads?: readonly ArrowEndpoint[]
}

/**
 * `outlines` joined with the stroke's end caps and heads into one outline, as Figma gives it, so a
 * translucent stroke shows neither a seam nor a darker overlap where they meet.
 */
export function joinEnds(r: SkiaRenderer, outlines: Path[], stroke: CappedStroke): Path[] {
  const ends = [
    ...(stroke.endCaps ?? []).map((cap) => endCapPath(r, cap, stroke.weight)),
    ...(stroke.heads ?? []).flatMap((head) => arrowHeadPath(r, head, stroke.weight) ?? [])
  ]
  if (ends.length === 0) return outlines
  const pieces = [...outlines, ...ends]
  const joined = unitedPath(r, pieces)
  if (!joined) return pieces
  for (const piece of pieces) piece.delete()
  return [joined]
}

/** Each contour of `path` as a path of its own, and whether it closes. */
function contoursOf(r: SkiaRenderer, path: Path): Array<{ path: Path; closed: boolean }> {
  const contours: Array<{ builder: PathBuilder; closed: boolean }> = []
  forEachVerb(r.ck, path, (verb, args) => {
    if (verb === r.ck.MOVE_VERB) contours.push({ builder: new r.ck.PathBuilder(), closed: false })
    const contour = contours.at(-1)
    if (!contour) return
    if (verb === r.ck.CLOSE_VERB) contour.closed = true
    appendVerb(r.ck, contour.builder, verb, args)
  })
  return contours.map(({ builder, closed }) => ({ path: builder.detachAndDelete(), closed }))
}

/**
 * The dashes `pattern` lays along `paths`, each stroked with `options`. As in Figma, the pattern is
 * fitted to each segment, a rounded corner being one, with half a dash at either end, and dashes
 * that meet at a corner run on through it in one, joined there.
 */
function dashOutlines(
  r: SkiaRenderer,
  paths: Path[],
  pattern: readonly number[],
  options: Parameters<Path['makeStroked']>[0]
): Path[] {
  const outlines: Path[] = []
  for (const path of paths) {
    for (const contour of contoursOf(r, path)) {
      const dashes = dashPath(r, contour.path, pattern, options, contour.closed)
      contour.path.delete()
      if (dashes) outlines.push(dashes)
    }
  }
  return outlines
}

/** The outlines of `paths` stroked with `options`, in dashes when `dash` has any. */
export function lineOutlines(
  r: SkiaRenderer,
  paths: Path[],
  dash: readonly number[],
  options: Parameters<Path['makeStroked']>[0]
): Path[] {
  if (dash.length > 0) return dashOutlines(r, paths, dash, options)
  return paths.flatMap((path) => path.makeStroked(options) ?? [])
}
