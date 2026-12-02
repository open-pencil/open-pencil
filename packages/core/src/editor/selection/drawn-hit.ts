import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { getWorldMatrix } from '@open-pencil/scene-graph/coordinate'
import Matrix from '@open-pencil/scene-graph/matrix'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import type { MotionView } from '#core/geometry/motion'
import { createSceneGeometry } from '#core/geometry/scene'

/** What a click at a canvas point selects among layers as they rest, the usual hit test. */
export type RestingHit = (point: Vector) => SceneNode | null

/** The layers a timeline moves under `frameId`, topmost first, as a click meets them. */
function drawingOrder(graph: SceneGraph, frameId: string, view: MotionView): string[] {
  const order: string[] = []
  const visit = (id: string) => {
    const node = graph.getNode(id)
    if (!node) return
    for (const child of node.childIds.toReversed()) visit(child)
    if (view.has(id)) order.push(id)
  }
  visit(frameId)
  return order
}

/** Whether one layer holds the other, or they are the same. */
const related = (graph: SceneGraph, a: string, b: string) =>
  graph.isDescendant(a, b) || graph.isDescendant(b, a)

/** A layer and its ancestors, the page's top first. */
function lineage(graph: SceneGraph, id: string): string[] {
  const chain: string[] = []
  graph.closest(id, (node) => {
    chain.unshift(node.id)
    return false
  })
  return chain
}

/** Whether `a` is drawn over `b`: later among the siblings where their lines part, or inside it. */
function drawnOver(graph: SceneGraph, a: string, b: string): boolean {
  const [lineA, lineB] = [lineage(graph, a), lineage(graph, b)]
  let at = 0
  while (at < lineA.length && at < lineB.length && lineA[at] === lineB[at]) at++
  // One holds the other: the one inside is drawn over it.
  if (at === lineA.length || at === lineB.length) return lineA.length > lineB.length
  const siblings = graph.getNode(lineA[at - 1] ?? '')?.childIds ?? []
  return siblings.indexOf(lineA[at]) > siblings.indexOf(lineB[at])
}

/**
 * The layer a click selects while a Motion timeline draws `view`: layers are hit where they are
 * drawn, not where they rest. A click on an animated layer is taken back to the same spot of it
 * at rest, its size included, and the usual hit test decides what it selects there; what rests
 * under the click counts only where it is drawn; and of the two, the one drawn on top wins.
 */
export function drawnHitAt(
  graph: SceneGraph,
  frameId: string,
  view: MotionView,
  point: Vector,
  pad: number,
  restingHit: RestingHit
): SceneNode | null {
  const drawn = createSceneGeometry(graph, null, view)
  /** Where the click falls on a layer as drawn, or null when it misses the layer there. */
  const onDrawn = (node: SceneNode) => {
    const local = drawn.toLocal(node, point)
    const box = drawn.node(node)
    const inside =
      local &&
      local.x >= -pad &&
      local.y >= -pad &&
      local.x <= box.width + pad &&
      local.y <= box.height + pad
    return inside ? { local, box } : null
  }

  let animated: SceneNode | null = null
  for (const id of drawingOrder(graph, frameId, view)) {
    const node = graph.getNode(id)
    const on = node && onDrawn(node)
    if (!node || !on) continue
    // The same spot of the layer at its own size: edges map to edges.
    const local = {
      x: on.box.width ? (on.local.x * node.width) / on.box.width : on.local.x,
      y: on.box.height ? (on.local.y * node.height) / on.box.height : on.local.y
    }
    const hit = restingHit(Matrix.mapPoint(getWorldMatrix(node, graph), local))
    if (hit && related(graph, hit.id, id)) {
      animated = hit
      break
    }
  }

  // What rests here, unless the timeline draws it, or a layer holding it, elsewhere.
  const resting = restingHit(point)
  const shown =
    resting && !graph.closest(resting.id, (node) => view.has(node.id) && onDrawn(node) === null)
      ? resting
      : null
  if (!animated || !shown) return animated ?? shown
  return drawnOver(graph, shown.id, animated.id) ? shown : animated
}
