import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { getWorldMatrix } from '@open-pencil/scene-graph/coordinate'
import type { DrawnPoint } from '@open-pencil/scene-graph/hit-test'
import Matrix from '@open-pencil/scene-graph/matrix'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { isTilted } from '@open-pencil/scene-graph/transform3d'

import type { MotionView } from '#core/geometry/motion'
import { createSceneGeometry } from '#core/geometry/scene'

/** A point no layer holds: where a click falls on a layer that cannot be drawn. */
const NOWHERE: Vector = { x: Number.NaN, y: Number.NaN }

/**
 * How a Motion timeline's `view` places layers for the hit test: a click on a layer, or on a
 * layer inside one, that the timeline draws elsewhere is taken back to the same spot of it at
 * rest, its size included, so edges map to edges. The hit test then meets every layer where it is
 * drawn, in the order they are drawn: one moved away leaves what it covered to be clicked, one
 * moved over another is hit above it, and one shrunk takes its old area with it.
 */
/**
 * Where a point across a layer's drawn size falls across its own size: inside, edges map to
 * edges; outside, it stays as far beyond the nearer edge, so a click's tolerance is the same in
 * canvas units however the timeline resized the layer.
 */
function restingAlong(at: number, drawnSize: number, size: number): number {
  if (at < 0) return at
  if (at > drawnSize) return size + at - drawnSize
  return drawnSize ? (at * size) / drawnSize : at
}

export function drawnPoints(graph: SceneGraph, view: MotionView): DrawnPoint {
  const drawn = createSceneGeometry(graph, null, view)
  const moved = new Map<string, boolean>()
  /** Whether the timeline or a 3D transform draws the layer, or one holding it, elsewhere. */
  const movedByView = (node: SceneNode): boolean => {
    let known = moved.get(node.id)
    if (known === undefined) {
      known = graph.closest(node.id, (each) => view.has(each.id) || isTilted(each)) !== undefined
      moved.set(node.id, known)
    }
    return known
  }
  const nodes = {
    getNode(id: string) {
      const node = graph.getNode(id)
      return node && drawn.node(node)
    }
  }
  const pointOn = (node: SceneNode, point: Vector): Vector => {
    if (!movedByView(node)) return point
    const local = drawn.toDrawnLocal(node, point)
    if (!local) return NOWHERE
    const box = drawn.node(node)
    const resting = {
      x: restingAlong(local.x, box.width, node.width),
      y: restingAlong(local.y, box.height, node.height)
    }
    return Matrix.mapPoint(getWorldMatrix(node, graph), resting)
  }
  return Object.assign(pointOn, { nodes })
}
