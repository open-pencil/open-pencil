import type { SceneGraph } from '@open-pencil/scene-graph'
import { sharedStyleLayers } from '@open-pencil/scene-graph/shared-styles'

const repaired = new WeakSet<SceneGraph>()

/**
 * Whether opening the document made extra library copies its own, which its file still holds
 * until it is saved: the app counts that as a change, so the document saves without them.
 */
export function madeDuplicateResourcesLocal(graph: SceneGraph): boolean {
  return repaired.has(graph)
}

/**
 * Makes the document's own the extra copies it holds of one library style, variable, or
 * collection, as `duplicateResourceIds` in `@open-pencil/fig` names them: OpenPencil 0.17 saved
 * one each time a paste brought in a library resource the document already had. References by
 * key read the first copy, so the others lose only their library key and version, and the next
 * save writes them without, which leaves the file as Figma would write it. With its key, a copy
 * would be saved by that key wherever a layer uses it, and reopen as the first copy.
 */
export function makeDuplicateResourcesLocal(graph: SceneGraph, ids: readonly string[]): void {
  if (ids.length === 0) return
  repaired.add(graph)
  const styles = sharedStyleLayers(graph)
  for (const id of ids) {
    const collection = graph.variableCollections.get(id)
    if (collection) {
      graph.willChangeCollection(id)
      delete collection.key
      delete collection.version
      continue
    }
    const variable = graph.variables.get(id)
    if (variable) {
      graph.willChangeVariable(id)
      delete variable.key
      delete variable.version
      continue
    }
    const style = styles.get(id)
    if (!style) continue
    const { key: _key, version: _version, ...rawNodeFields } = style.source.fig.rawNodeFields
    graph.updateNode(style.id, {
      source: { ...style.source, fig: { ...style.source.fig, rawNodeFields } }
    })
  }
}
