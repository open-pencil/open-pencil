import type { Canvas } from '@open-pencil/canvaskit'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { arrowLinesSegments } from '@open-pencil/scene-graph/arrow-caps'
import {
  CONNECTOR_CORNER_RADIUS,
  CONNECTOR_STROKE_WEIGHT,
  connectorNetwork,
  connectorOutline,
  routeConnector,
  type ConnectorSide
} from '@open-pencil/scene-graph/connectors'
import { getAxisAlignedBoundsInParent } from '@open-pencil/scene-graph/coordinate'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { inNodeSpace } from '#core/canvas/overlays/outline'
import type { RenderOverlays, SkiaRenderer } from '#core/canvas/renderer/skia'
import { strokeNodeShape } from '#core/canvas/strokes/draw'
import { quickAddPlacement, type QuickAddPlacement } from '#core/editor/connectors/quick-add'
import { canQuickAddShape, QUICK_ADD_HANDLE, quickAddHandles, viewportMatrix } from '#core/geometry'
import { vectorNetworkToPath } from '#core/vector'

/** A resting handle in screen pixels: a dot in half the selection's colour on a white rim. */
const DOT = { radius: 4, rimRadius: 6, alpha: 0.5 }
/** The handle the pointer is near, in screen pixels: its circle, outline, and arrow. */
const ARROW = { radius: 13, outline: 2, half: 5, wing: 4, width: 2 }
/** How dark the preview of what a click adds tints the board, as in FigJam. */
const PREVIEW = { fillAlpha: 0.08, lineAlpha: 0.15 }

function drawDot(r: SkiaRenderer, canvas: Canvas, { x, y }: Vector) {
  r.auxFill.setColor(r.ck.WHITE)
  canvas.drawCircle(x, y, DOT.rimRadius, r.auxFill)
  r.auxFill.setColor(r.selColor(DOT.alpha))
  canvas.drawCircle(x, y, DOT.radius, r.auxFill)
}

/** An arrow pointing out of the shape, white on the selection's colour where a press would land. */
function drawArrow(
  r: SkiaRenderer,
  canvas: Canvas,
  { x, y }: Vector,
  angle: number,
  active: boolean
) {
  r.auxFill.setColor(active ? r.selColor() : r.ck.WHITE)
  canvas.drawCircle(x, y, active ? QUICK_ADD_HANDLE.radius : ARROW.radius, r.auxFill)
  r.auxStroke.setPathEffect(null)
  r.auxStroke.setColor(r.selColor())
  r.auxStroke.setStrokeWidth(ARROW.outline)
  if (!active) canvas.drawCircle(x, y, ARROW.radius - ARROW.outline / 2, r.auxStroke)
  const { half, wing } = ARROW
  const path = new r.ck.PathBuilder()
    .moveTo(-half, 0)
    .lineTo(half, 0)
    .moveTo(half - wing, -wing)
    .lineTo(half, 0)
    .lineTo(half - wing, wing)
    .detachAndDelete()
  r.auxStroke.setStrokeWidth(ARROW.width)
  if (active) r.auxStroke.setColor(r.ck.WHITE)
  canvas.save()
  canvas.translate(x, y)
  canvas.rotate(angle, 0, 0)
  canvas.drawPath(path, r.auxStroke)
  canvas.restore()
  path.delete()
}

/** The connector a click adds, as the router runs it between the two shapes. */
function drawConnectorPreview(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  node: SceneNode,
  { delta, start, end, existing }: QuickAddPlacement,
  pageId: string
) {
  const box = getAxisAlignedBoundsInParent([node], pageId, graph)
  const pieces = routeConnector(
    'ELBOWED',
    { box, point: box, magnet: start, cap: 'NONE', outline: connectorOutline(node) },
    {
      box: existing
        ? getAxisAlignedBoundsInParent([existing], pageId, graph)
        : { ...box, x: box.x + delta.x, y: box.y + delta.y },
      point: box,
      magnet: end,
      cap: 'ARROW_LINES',
      outline: connectorOutline(existing ?? node)
    },
    CONNECTOR_STROKE_WEIGHT
  )
  const last = pieces.at(-1)
  if (!last) return
  const network = connectorNetwork(pieces, { x: 0, y: 0 }, { start: 'NONE', end: 'ARROW_LINES' })
  // One path, so the translucent line and arrow do not darken where they meet.
  const builder = new r.ck.PathBuilder()
  for (const path of vectorNetworkToPath(r.ck, network, CONNECTOR_CORNER_RADIUS)) {
    builder.addPath(path)
    path.delete()
  }
  const { from, to } = last
  const angle = Math.atan2(to.y - from.y, to.x - from.x)
  for (const wing of arrowLinesSegments(to.x, to.y, angle, CONNECTOR_STROKE_WEIGHT)) {
    builder.moveTo(wing.from.x, wing.from.y).lineTo(wing.to.x, wing.to.y)
  }
  const line = builder.detachAndDelete()
  r.auxStroke.setStrokeWidth(CONNECTOR_STROKE_WEIGHT)
  canvas.save()
  canvas.concat(viewportMatrix(r))
  canvas.drawPath(line, r.auxStroke)
  canvas.restore()
  line.delete()
}

/** What a click on the handle adds: a connector, and a copy of the shape if none is there. */
function drawPreview(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  node: SceneNode,
  side: ConnectorSide,
  pageId: string
) {
  const placement = quickAddPlacement(graph, node, side, pageId)
  if (placement.joined) return
  r.auxStroke.setPathEffect(null)
  r.auxStroke.setColor(r.ck.Color4f(0, 0, 0, PREVIEW.lineAlpha))
  if (!placement.existing) {
    canvas.save()
    canvas.translate(placement.delta.x * r.zoom, placement.delta.y * r.zoom)
    inNodeSpace(r, canvas, r.sceneGeometry(graph), node, () => {
      r.auxFill.setColor(r.ck.Color4f(0, 0, 0, PREVIEW.fillAlpha))
      strokeNodeShape(r, canvas, node, r.auxFill)
      if (!node.strokes.some((stroke) => stroke.visible)) return
      r.auxStroke.setStrokeWidth(node.strokeWeight)
      strokeNodeShape(r, canvas, node, r.auxStroke)
    })
    canvas.restore()
  }
  drawConnectorPreview(r, canvas, graph, node, placement, pageId)
}

/**
 * The handles around a selected shape that add a connected one, as FigJam draws them: dots, an
 * arrow for the one the pointer is near, and on it a preview of what a click adds.
 */
export function drawQuickAddHandles(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  selectedIds: ReadonlySet<string>,
  overlays: Pick<RenderOverlays, 'quickAddHover' | 'rotationPreview'>
) {
  if (selectedIds.size !== 1 || !r.pageId) return
  const [id] = selectedIds
  const node = graph.getNode(id)
  if (!node || !canQuickAddShape(graph, node, r.pageId)) return
  const hover = overlays.quickAddHover?.nodeId === id ? overlays.quickAddHover : null
  r.auxFill.setMaskFilter(null)
  if (hover?.active) drawPreview(r, canvas, graph, node, hover.side, r.pageId)
  const geometry = r.sceneGeometry(graph, overlays.rotationPreview)
  const { width, height } = geometry.node(node)
  const centre = geometry.toScreen(node, { x: width / 2, y: height / 2 }, r)
  for (const { side, point } of quickAddHandles(graph, node, r, geometry)) {
    if (hover?.side !== side) {
      drawDot(r, canvas, point)
      continue
    }
    // Away from the shape however it is turned, flipped, or skewed.
    const angle = (Math.atan2(point.y - centre.y, point.x - centre.x) * 180) / Math.PI
    drawArrow(r, canvas, point, angle, hover.active)
  }
}
