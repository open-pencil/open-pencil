import type { Canvas } from '@open-pencil/canvaskit'
import type { SceneGraph } from '@open-pencil/scene-graph'
import type { Color, Rect } from '@open-pencil/scene-graph/primitives'

import { inNodeSpace, withScreenStroke } from '#core/canvas/overlays/outline'
import type { PageKey } from '#core/canvas/renderer/page-key'
import type { RenderOverlays, SkiaRenderer } from '#core/canvas/renderer/skia'
import {
  TEXT_MATCH_COLOR,
  TEXT_MATCH_CURRENT_COLOR,
  TEXT_MATCH_FILL_ALPHA,
  TEXT_MATCH_PADDING,
  TEXT_MATCH_PLAIN_ALPHA,
  TEXT_MATCH_RADIUS
} from '#core/constants'
import { viewportMatrix } from '#core/geometry'
import { worldRectToScreen } from '#core/geometry/viewport'

import type { StagedTextMarkGroup } from './stage'

/** Text at most this many pixels high is marked plainly, without the rounded edge it would hide under. */
const PLAIN_MARK_FONT_PIXELS = 10

function inView({ x, y, width, height }: Rect, view: SkiaRenderer['worldViewport']): boolean {
  return x < view.x + view.w && view.x < x + width && y < view.y + view.h && view.y < y + height
}

/**
 * Marks the text Find found: each matched range, following its layer's rotation and cut where a
 * frame clips the layer, with the current match in a color of its own. The marks are see-through,
 * since they lie over the text rather than behind it. Text being typed is left unmarked.
 */
export function drawTextMatches(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  overlays: RenderOverlays,
  page: PageKey
): void {
  const { textMatches, rotationPreview } = overlays
  if (!textMatches?.matches.length) {
    r.textMatchStage.clear()
    return
  }
  const geometry = r.sceneGeometry(graph, rotationPreview)
  const pad = TEXT_MATCH_PADDING / r.zoom
  const groups = r.textMatchStage.update(page, {
    matches: textMatches.matches,
    preview: rotationPreview,
    editingTextId: overlays.editingTextId,
    fontsLoaded: r.fontsLoaded
  })
  for (const group of groups) {
    const plain = group.maxFontSize * r.zoom <= PLAIN_MARK_FONT_PIXELS
    if (plain) drawPlainMarks(r, canvas, group)
    for (const { node, marks, bounds, clip, cut } of group.layers) {
      if (!inView(bounds, r.worldViewport)) continue
      // The current match keeps its own color and edge at every size.
      const own = plain && !cut ? marks.filter((mark) => mark === textMatches.current) : marks
      if (own.length === 0) continue
      canvas.save()
      if (clip) {
        const { x, y, width, height } = worldRectToScreen(r, clip)
        canvas.clipRect(r.ck.XYWHRect(x, y, width, height), r.ck.ClipOp.Intersect, true)
      }
      inNodeSpace(r, canvas, geometry, node, () => {
        for (const mark of own) {
          const color = mark === textMatches.current ? TEXT_MATCH_CURRENT_COLOR : TEXT_MATCH_COLOR
          for (const rect of r.textMatchStage.rectsOf(r, node, mark))
            drawMark(r, canvas, rect, pad, color)
        }
      })
      canvas.restore()
    }
  }
}

function drawPlainMarks(r: SkiaRenderer, canvas: Canvas, group: StagedTextMarkGroup): void {
  const { r: red, g, b } = TEXT_MATCH_COLOR
  r.auxFill.setColor(r.ck.Color4f(red, g, b, TEXT_MATCH_PLAIN_ALPHA))
  canvas.save()
  canvas.concat(viewportMatrix(r))
  canvas.drawPath(r.textMatchStage.pathOf(r, group), r.auxFill)
  canvas.restore()
}

function drawMark(r: SkiaRenderer, canvas: Canvas, rect: Rect, pad: number, color: Color): void {
  const radius = TEXT_MATCH_RADIUS / r.zoom
  const shape = r.ck.RRectXY(
    r.ck.LTRBRect(
      rect.x - pad,
      rect.y - pad,
      rect.x + rect.width + pad,
      rect.y + rect.height + pad
    ),
    radius,
    radius
  )
  r.auxFill.setColor(r.ck.Color4f(color.r, color.g, color.b, TEXT_MATCH_FILL_ALPHA))
  canvas.drawRRect(shape, r.auxFill)
  withScreenStroke(r, { color: r.ck.Color4f(color.r, color.g, color.b, 1) }, (paint) =>
    canvas.drawRRect(shape, paint)
  )
}
