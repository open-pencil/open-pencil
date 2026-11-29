import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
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

export const LIBRARY_RED: Color = { r: 1, g: 0, b: 0, a: 1 }

/**
 * A document as OpenPencil 0.17 saved one after the same library style and variable were pasted
 * into it twice (#2441): each paste brought its own copy of the style, the variable, and its
 * collection, all keeping the library's key and version. Layers `Pasted 0`/`1` use the styles,
 * `Bound 0`/`1` the variables.
 */
export function libraryResourcesPastedTwice(): SceneGraph {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  for (const index of [0, 1]) {
    const collection = graph.createCollection('Brand')
    Object.assign(collection, { key: 'collection-key', version: '1:1' })
    graph.createMode(collection.id, 'Dark')
    const variable = graph.createVariable('Brand/Red', 'COLOR', collection.id, LIBRARY_RED)
    Object.assign(variable, { key: 'variable-key', version: '1:2' })
    const style = addLibraryFillStyle(graph, {
      key: 'style-key',
      version: '2158:4',
      color: LIBRARY_RED
    })
    graph.createNode('RECTANGLE', page, {
      name: `Pasted ${index}`,
      fills: solidFill(LIBRARY_RED),
      fillStyleId: style.source.id ?? undefined
    })
    graph.createNode('RECTANGLE', page, {
      name: `Bound ${index}`,
      fills: solidFill({ r: 0, g: 0, b: 1, a: 1 }),
      boundVariables: { 'fills/0/color': variable.id }
    })
  }
  return graph
}
