import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { resolvedValueBindings, variableText } from '@open-pencil/scene-graph/variables'

import { savedAliasLayout } from './alias-glyphs'

/**
 * Resolve values once occurrence hierarchy and modes exist. Visibility uses the
 * shared override-aware resolver. Text bindings supersede literal text overrides:
 * Figma saves resolved characters on a bound layer, but only the binding on an override.
 * Later variable and mode changes re-resolve these values through the editor.
 */
export function applyDocumentValueBindings(
  graph: SceneGraph,
  materialized: readonly SceneNode[]
): void {
  const keepsLayout = savedAliasLayout(graph, materialized)
  for (const node of materialized) {
    if (node.boundVariables.visible) {
      const { visible } = resolvedValueBindings(graph, node)
      if (visible !== undefined) graph.updateNode(node.id, { visible })
    }
    if (node.type !== 'TEXT') continue
    const variableId = node.boundVariables.text
    if (!variableId) continue
    const text = variableText(graph.resolveVariableForNode(node.id, variableId))
    if (text === undefined || text === node.text) continue
    graph.updateNode(
      node.id,
      keepsLayout(node, text)
        ? { text, derivedLayout: node.derivedLayout, derivedTextGlyphs: node.derivedTextGlyphs }
        : { text }
    )
  }
}
