// Draws layers that share a 3D space by their depth, split where they cross.
import type { Canvas, Path } from '@open-pencil/canvaskit'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { unionVisualBounds, type VisualBounds } from '@open-pencil/scene-graph/geometry'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import {
  backToFront,
  flattened,
  keptBy,
  layerTilt,
  projectedPolygon,
  sharesSpace,
  spacePlanes,
  stretchAt,
  type LayerTilt,
  type PlaneCut,
  type PlanePiece
} from '@open-pencil/scene-graph/transform3d'

import { projectedNode } from '#core/geometry'
import { localPaintBounds } from '#core/geometry/render-bounds'

import { animatedNode, holdsMovingLayer } from './layer-motion'
import { drawnLocalMatrix } from './placement'
import type { SkiaRenderer, RenderOverlays } from './renderer/skia'
import { mapLayerBounds } from './renderer/visual-bounds'
import { isOpaquePaint } from './shadows/silhouette'

/**
 * How far past a crossing the part behind it is drawn, in units of the page. Each edge there is
 * antialiased, so parts that only met would let what is behind them through.
 */
const OVERLAP = 2

/**
 * Whether a layer covers what is behind it, so a part of it drawn twice looks as if drawn once. A
 * soft shadow would not.
 */
function covers(node: SceneNode): boolean {
  const blends = node.blendMode !== 'PASS_THROUGH' && node.blendMode !== 'NORMAL'
  if (blends || node.opacity < 1 || node.effects.some((effect) => effect.visible)) return false
  return node.fills.some(isOpaquePaint)
}

/** A cut moved `OVERLAP` out from the part it keeps, for a layer placed by `matrix`. */
function loosened({ line, nearer }: PlaneCut, matrix: Mat3): PlaneCut {
  const [a, b, c] = line
  const length = a * a + b * b
  if (length === 0) return { line, nearer }
  const [xx, xy, , yx, yy] = stretchAt(matrix, { x: (-a * c) / length, y: (-b * c) / length })
  const area = Math.abs(xx * yy - xy * yx)
  if (area === 0) return { line, nearer }
  // How far apart lines a unit from each other in the layer are once it is placed.
  const across = Math.hypot(yy * a - yx * b, xx * b - xy * a) / area
  return { line: [a, b, c + OVERLAP * across], nearer }
}

function pieceClip(r: SkiaRenderer, piece: PlanePiece, loose: boolean): Path {
  const matrix = flattened(piece.plane.space)
  const cuts = piece.cuts.map((cut) => (loose && !cut.nearer ? loosened(cut, matrix) : cut))
  const outline = projectedPolygon(matrix, cuts.reduce(keptBy, piece.whole))
  const builder = new r.ck.PathBuilder()
  builder.addPolygon(
    outline.flatMap(({ x, y }) => [x, y]),
    true
  )
  return builder.detachAndDelete()
}

/**
 * Draws a container whose layers share its space, with the spaces joined to it, from the farthest
 * layer to the nearest. `draw` draws one plane's layer, placed and shown as the overlays' `planes`
 * say, without the layers in planes of their own.
 */
export function renderSpace(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  root: SceneNode,
  overlays: RenderOverlays,
  draw: (nodeId: string, overlays: RenderOverlays) => void
): void {
  const preview = overlays.rotationPreview
  const drawn = new Map<string, SceneNode>()
  // Where a timeline or a turn being previewed has each layer, rather than where it rests.
  const nodes = {
    getNode(id: string) {
      const known = drawn.get(id)
      const stored = known ? undefined : graph.getNode(id)
      if (!stored) return known
      const node = projectedNode(animatedNode(stored, overlays), preview)
      drawn.set(id, node)
      return node
    }
  }
  const placeOf = (node: SceneNode) => drawnLocalMatrix(node, overlays)
  const planes = spacePlanes(nodes, nodes.getNode(root.id) ?? root, placeOf)
  const tilts = new Map<string, LayerTilt>(planes.map(({ node, tilt }) => [node.id, tilt]))

  const ownAxes = (id: string): VisualBounds | null => {
    const stored = graph.getNode(id)
    return stored?.visible ? r.renderedBounds.ownAxes(graph, stored, preview) : null
  }
  const boundsOf = (node: SceneNode): VisualBounds => {
    const box = { minX: 0, minY: 0, maxX: node.width, maxY: node.height }
    // Stored bounds are of a layer at rest, which one a timeline moves or moves layers in leaves.
    const moves = overlays.motion?.has(node.id) === true || holdsMovingLayer(graph, node, overlays)
    if (!sharesSpace(node) && !moves) return ownAxes(node.id) ?? box
    let bounds = unionVisualBounds(localPaintBounds(node, false), box)
    for (const id of node.childIds) {
      const child = tilts.has(id) ? undefined : nodes.getNode(id)
      if (!child?.visible) continue
      const tilt = layerTilt(nodes, child, placeOf(child))
      const place = tilt ? Matrix.multiply(tilt.matrix, placeOf(child)) : placeOf(child)
      bounds = unionVisualBounds(bounds, mapLayerBounds(place, boundsOf(child)))
    }
    return bounds ?? box
  }

  const planeOverlays = { ...overlays, planes: tilts }
  for (const piece of backToFront(planes, ({ node }) => boundsOf(node))) {
    const { node } = piece.plane
    if (piece.cuts.length === 0) {
      draw(node.id, planeOverlays)
      continue
    }
    const loose = covers(node)
    const clip = pieceClip(r, piece, loose)
    canvas.save()
    canvas.clipPath(clip, r.ck.ClipOp.Intersect, loose)
    draw(node.id, planeOverlays)
    canvas.restore()
    clip.delete()
  }
}
