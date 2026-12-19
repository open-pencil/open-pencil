import { isEqual } from 'es-toolkit'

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
    const instance = graph.closest(node.id, (layer) => layer.type === 'INSTANCE')
    for (const field of Object.keys(node.boundVariables)) {
      const target = paintBindingTarget(field)
      if (!target) continue
      if (instance || takesStyleColorInContext(graph, node, field, target)) {
        applyBoundPaintColor(graph, node, field)
      }
    }
  }
}

/** Style expansion copied the style's cache, not the layer's. Only refresh a matching
 * binding when the two contexts actually resolve to different colors. */
function takesStyleColorInContext(
  graph: SceneGraph,
  node: SceneNode,
  field: string,
  target: NonNullable<ReturnType<typeof paintBindingTarget>>
): boolean {
  const id = target.list === 'fills' ? node.fillStyleId : node.strokeStyleId
  if (!id) return false
  const style = graph.getSharedStyleNode(id, 'FILL')
  const variable = node.boundVariables[field]
  if (!style || style.boundVariables[`fills/${target.index}/color`] !== variable) return false
  const original = graph.resolveColorVariableForNode(style.id, variable)
  const placed = graph.resolveColorVariableForNode(node.id, variable)
  return !!original && !!placed && !isEqual(original, placed)
}
