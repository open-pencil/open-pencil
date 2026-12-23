import type { Path } from '@open-pencil/canvaskit'
import type { Stroke } from '@open-pencil/scene-graph'
import type { ArrowEndpoint, PlainEndCap } from '@open-pencil/scene-graph/arrow-caps'

import { unitedPath } from '#core/canvas/paths/union'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'

import { arrowHeadPath, endCapPath } from './draw'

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

/**
 * The dashes `pattern` lays along each contour of `paths`, from its start, each stroked with
 * `options` and flat at its ends, as a dash effect draws them.
 */
function dashOutlines(
  r: SkiaRenderer,
  paths: Path[],
  pattern: readonly number[],
  options: Parameters<Path['makeStroked']>[0]
): Path[] {
  const outlines: Path[] = []
  for (const path of paths) {
    const contours = new r.ck.ContourMeasureIter(path, false, 1)
    try {
      for (let contour = contours.next(); contour; contour = contours.next()) {
        const length = contour.length()
        for (let at = 0, index = 0; at < length; at += pattern[index % pattern.length], index++) {
          if (index % 2 === 1) continue
          const dash = contour.getSegment(
            at,
            Math.min(length, at + pattern[index % pattern.length]),
            true
          )
          const outline = dash.makeStroked(options)
          dash.delete()
          if (outline) outlines.push(outline)
        }
        contour.delete()
      }
    } finally {
      contours.delete()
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
