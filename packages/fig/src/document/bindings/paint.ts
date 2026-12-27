import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  applyBoundPaintColor,
  paintBindingTarget,
  recordWrittenBoundPaints
} from '@open-pencil/scene-graph/variables'

/**
 * A saved bound paint is Figma's cache of its variable, edits included, and stays as saved until
 * the color its variable gives the layer changes, so the colors the variables give now count as
 * the ones last applied. An instance and the layers inside it show their variables in the
 * instance's own context instead, overridden paints too, so they take their colors once
 * occurrence hierarchy and modes are available.
 */
export function applyDocumentPaintBindings(
  graph: SceneGraph,
  materialized: readonly SceneNode[]
): void {
  for (const node of materialized) {
    recordWrittenBoundPaints(graph, node, { fills: node.fills, strokes: node.strokes })
    if (!isInInstance(graph, node)) continue
    for (const field of Object.keys(node.boundVariables)) {
      if (paintBindingTarget(field)) applyBoundPaintColor(graph, node, field)
    }
  }
}

/** Whether the layer is an instance or inside one, which draws it in that instance's context. */
function isInInstance(graph: SceneGraph, node: SceneNode): boolean {
  return graph.closest(node.id, (layer) => layer.type === 'INSTANCE') !== undefined
}
