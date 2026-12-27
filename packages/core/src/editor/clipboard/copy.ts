import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { clonedLayerIds, parseInstanceLayerId } from '@open-pencil/scene-graph/instances'
import { remapCopiedReferences } from '@open-pencil/scene-graph/transfer'

import { buildFigmaClipboardHTML } from '#core/clipboard'
import type { EditorContext } from '#core/editor/types'

import {
  captureClipboardSnapshot,
  type ClipboardNodeTree,
  type ClipboardSnapshot
} from './snapshot'

export type { ClipboardSnapshot } from './snapshot'

export interface CopyOptions {
  /** Copy properties: the same layers, marked so Paste skips them and Paste properties reads them. */
  properties?: boolean
}

export interface ClipboardPayload {
  snapshot?: ClipboardSnapshot
  html: string
  plainText: string
}

/**
 * The Figma payload is encoded from the snapshot alone, so everything the encoder resolves
 * by id — component dependencies, styles, variables — has to be indexed alongside the nodes.
 */
function graphForSnapshot(ctx: EditorContext, snapshot: ClipboardSnapshot): SceneGraph {
  const graph = new SceneGraph()
  graph.documentColorSpace = ctx.graph.documentColorSpace
  graph.images = snapshot.images
  function index(node: ClipboardNodeTree) {
    graph.nodes.set(node.id, node)
    for (const child of node.children ?? []) index(child)
  }
  for (const node of snapshot.nodes) index(node)
  for (const node of snapshot.componentDependencies) index(node)
  for (const node of snapshot.styleDefinitions) index(node)
  for (const collection of snapshot.variableDependencies.collections)
    graph.variableCollections.set(collection.id, collection)
  for (const variable of snapshot.variableDependencies.variables)
    graph.variables.set(variable.id, variable)
  return graph
}

/** A copy of a nested instance whose outermost instance, which names its layers, was not copied. */
function isDetachedCopy(graph: SceneGraph, node: SceneNode): boolean {
  const address = node.type === 'INSTANCE' ? parseInstanceLayerId(node.id) : null
  return !!address && !graph.nodes.has(address.owner)
}

/**
 * The layers the clipboard writes, with copies of nested instances taken without their owner
 * named as clones of them are: the capture gives each the overrides its owner recorded inside
 * it, and the encoder reads them from the instance its layers are named after. The snapshot
 * keeps its ids for Paste, so only the encoder's graph is renamed, on copies of its layers.
 */
function writtenLayers(graph: SceneGraph, roots: readonly SceneNode[]): SceneNode[] {
  const detached = [...graph.nodes.values()].filter(
    (node) =>
      isDetachedCopy(graph, node) &&
      !(
        node.parentId && graph.closest(node.parentId, (ancestor) => isDetachedCopy(graph, ancestor))
      )
  )
  if (detached.length === 0) return [...roots]
  for (const [id, node] of graph.nodes) {
    // The tree's own children are indexed beside it.
    const fields = { ...node }
    Reflect.deleteProperty(fields, 'children')
    graph.nodes.set(id, structuredClone(fields))
  }
  const ids = new Map(detached.flatMap((node) => [...clonedLayerIds(graph, node)]))
  graph.renameNodes(ids)
  // Layers that keep their ids, such as another selected instance, can name renamed ones too.
  const unchanged = [...graph.nodes.keys()].map((id) => [id, id] as const)
  remapCopiedReferences(graph, new Map([...unchanged, ...ids]))
  return roots.flatMap((root) => graph.getNode(ids.get(root.id) ?? root.id) ?? [])
}

export function createClipboardCopyActions(ctx: EditorContext) {
  async function prepareCopy(
    selectedNodes: SceneNode[],
    options: CopyOptions = {}
  ): Promise<ClipboardPayload> {
    if (selectedNodes.length === 0) return { html: '', plainText: '' }
    const snapshot = captureClipboardSnapshot(ctx.graph, selectedNodes)
    if (options.properties) snapshot.properties = true
    const plainText = snapshot.nodes.map((node) => node.name).join('\n')
    const graph = graphForSnapshot(ctx, snapshot)
    const html = await buildFigmaClipboardHTML(
      writtenLayers(graph, snapshot.nodes),
      graph,
      options.properties ? 'STYLE_PROPERTIES' : 'UNKNOWN'
    )
    if (!html) throw new Error('Could not encode selection for the clipboard')
    return { html, plainText, snapshot }
  }
  return { prepareCopy }
}
