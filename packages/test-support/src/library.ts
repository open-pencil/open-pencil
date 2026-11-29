import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { internalCanvas, newSharedStyleId } from '@open-pencil/scene-graph/shared-styles'

/** A solid fill of `color`, as a style or a layer carries one. */
export function solidFill(color: Color) {
  return [
    { type: 'SOLID' as const, color, opacity: 1, visible: true, blendMode: 'NORMAL' as const }
  ]
}

/**
 * A fill style a document took from a library, keyed with the library key and version a `.fig`
 * file keeps for it, on the document's internal canvas as a file keeps its styles.
 */
export function addLibraryFillStyle(
  graph: SceneGraph,
  {
    key,
    version,
    color,
    name = 'Brand/Red'
  }: { key: string; version: string; color: Color; name?: string }
): SceneNode {
  const source = createDefaultNode(() => 'seed', 'RECTANGLE').source
  return graph.preserveSourceMetadataDuring(() =>
    graph.createNode('RECTANGLE', internalCanvas(graph).id, {
      name,
      sharedStyleType: 'FILL',
      fills: solidFill(color),
      source: {
        ...source,
        format: 'fig',
        id: newSharedStyleId(),
        fig: { ...source.fig, rawNodeFields: { key, version } }
      }
    })
  )
}
