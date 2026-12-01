import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { copyImages } from '@open-pencil/scene-graph/images'
import { sharedStyleLayers } from '@open-pencil/scene-graph/shared-styles'
import {
  copyVariableTables,
  layerDependencies,
  remapCopiedReferences,
  variableDependencies
} from '@open-pencil/scene-graph/transfer'

import { diffLibraryManifests } from './diff'
import { copyLibraryTree, libraryDefinitionSource, libraryDependencyRoots } from './materialize'
import { createLibraryRevision } from './revision'
import type {
  ComponentLibraryRevision,
  LibraryAssetChange,
  LibraryAssetDescriptor,
  PublishLibraryInput
} from './types'

export interface SelectiveLibraryRevisionInput extends Omit<
  PublishLibraryInput,
  'graph' | 'assetIds' | 'libraryId' | 'previousRevisionId'
> {
  previous: ComponentLibraryRevision
  sourceGraph: SceneGraph
  selectedAssetKeys: ReadonlySet<string>
}

export async function discoverPublishableLibraryChanges(
  previous: ComponentLibraryRevision,
  sourceGraph: SceneGraph
): Promise<{ current: ComponentLibraryRevision; changes: LibraryAssetChange[] }> {
  const current = await createLibraryRevision({
    libraryId: previous.manifest.libraryId,
    name: previous.manifest.name,
    graph: sourceGraph,
    previousRevisionId: previous.manifest.revisionId,
    publishedAt: previous.manifest.publishedAt
  })
  return { current, changes: diffLibraryManifests(previous.manifest, current.manifest) }
}

/** The collections among `assets`, as their source collections. */
function collectionIds(assets: readonly LibraryAssetDescriptor[]): string[] {
  return assets.flatMap((asset) => (asset.type === 'VARIABLE_COLLECTION' ? [asset.sourceId] : []))
}

/** The components and sets a revision being built holds, by the asset key each goes by. */
type HeldDefinitions = ReadonlyMap<string, string>

interface CopiedAssets {
  /** The copies of the node assets: components, sets, and styles. */
  nodeIds: string[]
  /** The variables and collections the assets need, by their revision IDs. */
  variables: Set<string>
  collections: Set<string>
  /** The components and sets copied, assets and the ones they use alike. */
  definitions: HeldDefinitions
}

/**
 * The layers of `root`, a component or set of `source`, paired with those of `held`, the copy of
 * the same definition `target` already holds, by the library layer each draws. Undefined when a
 * component in it has no pair, such as a variant the held copy no longer has.
 */
function pairHeldDefinition(
  source: SceneGraph,
  root: SceneNode,
  target: SceneGraph,
  held: SceneNode
): Map<string, string> | undefined {
  const byLayer = new Map<string, string>()
  const index = (node: SceneNode) => {
    if (node.libraryLayerId) byLayer.set(node.libraryLayerId, node.id)
    for (const child of target.getChildren(node.id)) index(child)
  }
  index(held)
  const pairs = new Map<string, string>()
  const pair = (node: SceneNode): boolean => {
    const match = node.libraryLayerId ? byLayer.get(node.libraryLayerId) : undefined
    if (match) pairs.set(node.id, match)
    else if (node.type === 'COMPONENT' || node.type === 'COMPONENT_SET') return false
    return source.getChildren(node.id).every(pair)
  }
  return pair(root) ? pairs : undefined
}

/**
 * Copies `assets` of `source` into `target`, with the components and styles they use, and the
 * images those paint with. A component they use that `heldComponents` already has, as a published asset
 * brought it, is drawn from there rather than copied again: a revision holds one definition of
 * each component, so a kept asset draws the version published beside it. Variables are only
 * gathered: which revision each collection comes from is decided once every asset is in.
 */
function copyAssets(
  target: SceneGraph,
  source: ComponentLibraryRevision,
  assets: LibraryAssetDescriptor[],
  pageId: string,
  heldComponents: HeldDefinitions = new Map()
): CopiedAssets {
  const nodeAssets = assets.filter((asset) => asset.type !== 'VARIABLE_COLLECTION')
  const assetIds = new Set(nodeAssets.map((asset) => asset.sourceId))
  const mappedIds = new Map<string, string>()
  const aliases = new Map<string, string>()
  const definitions = new Map<string, string>()
  const roots = new Map(
    nodeAssets.flatMap((asset) =>
      libraryDependencyRoots(source, asset).map((root) => [root.id, root] as const)
    )
  )
  for (const root of roots.values()) {
    const key = libraryDefinitionSource(source, root.id)?.identity.assetKey
    const heldId = key && !assetIds.has(root.id) ? heldComponents.get(key) : undefined
    const heldRoot = heldId ? target.getNode(heldId) : undefined
    const paired = heldRoot && pairHeldDefinition(source.graph, root, target, heldRoot)
    if (paired) {
      for (const [id, heldLayer] of paired) aliases.set(id, heldLayer)
      continue
    }
    copyLibraryTree(source.graph, target, root.id, pageId, mappedIds)
    const copy = mappedIds.get(root.id)
    if (key && copy && (root.type === 'COMPONENT' || root.type === 'COMPONENT_SET'))
      definitions.set(key, copy)
  }
  const dependencies = layerDependencies(
    source.graph,
    [...mappedIds.keys()].flatMap((id) => source.graph.getNode(id) ?? [])
  )
  // A style the target already holds, as a republished one is, keeps that version: layers name
  // styles by ID, so a second copy would leave which one they use to chance.
  const held = sharedStyleLayers(target)
  for (const style of dependencies.styles)
    if (!style.source.id || !held.has(style.source.id))
      copyLibraryTree(source.graph, target, style.id, pageId, mappedIds)
  remapCopiedReferences(target, mappedIds, { followTextLinks: true, aliases })
  copyImages(source.graph.images, target.images, dependencies.images)
  const collections = collectionIds(assets)
  const published = variableDependencies(
    source.graph,
    collections.flatMap((id) => source.graph.variableCollections.get(id)?.variableIds ?? [])
  )
  return {
    nodeIds: nodeAssets.flatMap((asset) => mappedIds.get(asset.sourceId) ?? []),
    variables: new Set([...dependencies.variables, ...published.variables]),
    collections: new Set([...dependencies.collections, ...published.collections, ...collections]),
    definitions
  }
}

export async function createSelectiveLibraryRevision(
  input: SelectiveLibraryRevisionInput
): Promise<ComponentLibraryRevision> {
  const { current, changes } = await discoverPublishableLibraryChanges(
    input.previous,
    input.sourceGraph
  )
  const selectedChanges = changes.filter((change) => input.selectedAssetKeys.has(change.asset.key))
  if (selectedChanges.length === 0) throw new Error('No library changes selected')

  const selectedKeys = new Set(selectedChanges.map((change) => change.asset.key))
  const removedKeys = new Set(
    selectedChanges.flatMap((change) => (change.kind === 'removed' ? [change.asset.key] : []))
  )
  const currentAssets = current.manifest.assets.filter((asset) => selectedKeys.has(asset.key))
  const retainedAssets = input.previous.manifest.assets.filter(
    (asset) => !selectedKeys.has(asset.key) && !removedKeys.has(asset.key)
  )
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const selected = copyAssets(graph, current, currentAssets, page.id)
  const retained = copyAssets(graph, input.previous, retainedAssets, page.id, selected.definitions)
  // A collection whose change is not published stays as the previous revision has it.
  const retainedCollections = new Set(collectionIds(retainedAssets))
  copyVariableTables(
    graph,
    new Set([...selected.variables, ...retained.variables]),
    new Set([...selected.collections, ...retained.collections]),
    (id) =>
      retainedCollections.has(id)
        ? [input.previous.graph, current.graph]
        : [current.graph, input.previous.graph]
  )
  return createLibraryRevision({
    libraryId: input.previous.manifest.libraryId,
    name: input.name,
    graph,
    assetIds: [
      ...selected.nodeIds,
      ...retained.nodeIds,
      ...collectionIds([...currentAssets, ...retainedAssets])
    ],
    keepLayerIdentities: true,
    previousRevisionId: input.previous.manifest.revisionId,
    description: input.description,
    publishedAt: input.publishedAt,
    renderThumbnail: input.renderThumbnail
  })
}
