import type { SceneNode } from '@open-pencil/scene-graph'
import { mapInteractionReferences } from '@open-pencil/scene-graph/interactions'
import { remapStyleRunReferences } from '@open-pencil/scene-graph/text'

/** Points the links in a layer's text, and its interactions, at the layers `layerOf` gives. */
export function linkToLayers(node: SceneNode, layerOf: (id: string) => string): void {
  if (node.interactions.length > 0)
    node.interactions = mapInteractionReferences(node.interactions, { target: layerOf })
  if (node.styleRuns.length > 0)
    node.styleRuns = remapStyleRunReferences(node.styleRuns, {
      variable: (id) => id,
      style: (id) => id,
      node: layerOf
    })
}
