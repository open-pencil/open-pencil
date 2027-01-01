import { getWorldMatrix } from '../coordinate'
import type { SceneGraph } from '../graph'
import Matrix, { type Mat3 } from '../matrix'
import type { Vector } from '../primitives'
import type { SceneNode } from '../types'
import { drawnPlace, isDrawnTilted, pointOnDrawnLayer, type DrawnPlace } from './drawn'

/**
 * Where a canvas point falls on a layer as it rests, for a point on the layer where it is drawn:
 * the same spot of it, so a layer drawn moved, turned, or resized is hit where it is drawn.
 */
export interface DrawnPoint {
  (node: SceneNode, point: Vector): Vector
  /** The layers as they are drawn, where that is not as the graph has them, for their depth. */
  nodes?: Pick<SceneGraph, 'getNode'>
}

/** Where no layer is: what a point falls on for a layer that does not show. */
const NOWHERE: Vector = { x: Number.NaN, y: Number.NaN }

/** Where layers with 3D transforms are drawn, or nothing when the document has none. */
export function tiltedPoints(graph: SceneGraph): DrawnPoint | undefined {
  if (!graph.hasTiltedLayers()) return undefined
  const places = new Map<string, { drawn: DrawnPlace; rest: Mat3 } | null>()
  return (node, point) => {
    let place = places.get(node.id)
    if (place === undefined) {
      place = isDrawnTilted(graph, node)
        ? { drawn: drawnPlace(graph, node), rest: getWorldMatrix(node, graph) }
        : null
      places.set(node.id, place)
    }
    if (!place) return point
    const local = pointOnDrawnLayer(place.drawn, point)
    return local ? Matrix.mapPoint(place.rest, local) : NOWHERE
  }
}
