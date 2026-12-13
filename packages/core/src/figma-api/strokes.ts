import type { SceneGraph, SceneNode, Stroke } from '@open-pencil/scene-graph'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import {
  independentStrokeWeightChanges,
  STROKE_WEIGHT_SIDES,
  uniformStrokeWeightChanges,
  type StrokeSideWeightField
} from '@open-pencil/scene-graph/strokes'
import { claimedSideFields } from '@open-pencil/scene-graph/variables'

/**
 * Sets the weight of all of a node's strokes and the weight it keeps with none, as Figma's
 * node-level `strokeWeight` does, on every side of strokes set apart by side too; the graph gives
 * the strokes the layer's value (`strokeLineChanges`).
 */
export function setStrokeWeight(graph: SceneGraph, node: SceneNode, weight: number): void {
  const changes = { ...uniformStrokeWeightChanges(node), strokeWeight: weight }
  graph.updateNode(node.id, changes)
  recordInstanceOverride(graph, node.id, Object.keys(changes))
}

/** Sets the alignment of all of a node's strokes and the one it keeps with none. */
export function setStrokeAlign(graph: SceneGraph, node: SceneNode, align: Stroke['align']): void {
  graph.updateNode(node.id, { strokeAlign: align })
  recordInstanceOverride(graph, node.id, ['strokeAlign'])
}

/** Dashes the layer and every stroke on it. */
export function setDashPattern(
  graph: SceneGraph,
  node: SceneNode,
  pattern: readonly number[]
): void {
  graph.updateNode(node.id, { dashPattern: [...pattern] })
  recordInstanceOverride(graph, node.id, ['dashPattern'])
}

export function setIndependentStrokeWeight(
  graph: SceneGraph,
  nodeId: string,
  field: StrokeSideWeightField,
  value: number
): void {
  const node = graph.getNode(nodeId)
  if (!node) return
  const changes = { ...independentStrokeWeightChanges(node), [field]: value }
  const claimed = claimedSideFields(graph, node, changes, STROKE_WEIGHT_SIDES, field)
  graph.updateNode(nodeId, changes)
  recordInstanceOverride(graph, nodeId, claimed)
}
