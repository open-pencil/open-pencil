import { pick } from 'es-toolkit/object'
import { isEmptyObject } from 'es-toolkit/predicate'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  createStyleBindingLookup,
  resolvedRunFaces,
  resolvedValueBindings,
  valueBindingResults,
  variableText
} from '@open-pencil/scene-graph/variables'

/**
 * Resolve values once occurrence hierarchy and modes exist. Visibility uses the
 * shared override-aware resolver. Text bindings supersede literal text overrides:
 * Figma saves resolved characters on a bound layer, but only the binding on an override.
 * Fonts resolve on the text and on its ranges, which Figma saves as the component holds them.
 * Later variable and mode changes re-resolve these values through the editor.
 */
export function applyDocumentValueBindings(
  graph: SceneGraph,
  materialized: readonly SceneNode[]
): void {
  const styles = createStyleBindingLookup(graph)
  for (const node of materialized) {
    if (node.boundVariables.visible) {
      const { visible } = resolvedValueBindings(graph, node, styles)
      if (visible !== undefined) graph.updateNode(node.id, { visible })
    }
    if (node.type !== 'TEXT') continue
    const face = pick(
      resolvedValueBindings(graph, node, styles),
      valueBindingResults(['fontFamily', 'fontStyle'])
    )
    if (!isEmptyObject(face)) graph.updateNode(node.id, face)
    const runs = resolvedRunFaces(graph, node, styles)
    if (runs.styleRuns) graph.updateNode(node.id, runs)
    const variableId = node.boundVariables.text
    if (!variableId) continue
    const text = variableText(graph.resolveVariableForNode(node.id, variableId))
    if (text === undefined || text === node.text) continue
    graph.updateNode(node.id, { text })
  }
}
