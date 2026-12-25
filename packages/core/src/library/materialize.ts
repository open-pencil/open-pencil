import type { LibraryAssetSource, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { cloneNodeProps } from '@open-pencil/scene-graph/copy'
import {
  copyLayerTrees,
  isInstanceLayerId,
  rememberPublishedContent
} from '@open-pencil/scene-graph/instances'
import { remapCopiedReferences } from '@open-pencil/scene-graph/transfer'

import { isLibraryComponentAsset } from './asset-keys'
import { findLibraryDefinition } from './definitions'
import { bindLibraryRevision } from './held'
import { assertLibraryAssetKey, assertLibraryId, libraryAssetIdentityKey } from './identity'
import { applyLibraryResources } from './resources'
import type { ComponentLibraryRevision, LibraryAssetDescriptor } from './types'
import { assetComponent } from './variants'

const INTERNAL_LIBRARY_PAGE_NAME = 'OpenPencil library definitions'

export interface MaterializedLibraryAsset {
  componentId: string
  componentSetId: string | null
  pageId: string
  created: boolean
}

export function getInternalLibraryPage(graph: SceneGraph): SceneNode {
  const existing = graph
    .getPages(true)
    .find((page) => page.internalOnly && page.name === INTERNAL_LIBRARY_PAGE_NAME)
  if (existing) return existing
  const page = graph.addPage(INTERNAL_LIBRARY_PAGE_NAME)
  graph.updateNode(page.id, { internalOnly: true, visible: false, locked: true })
  return graph.getNode(page.id) ?? page
}

export function libraryDependencyRoots(
  revision: ComponentLibraryRevision,
  descriptor: LibraryAssetDescriptor
): SceneNode[] {
  const root = revision.graph.getNode(descriptor.sourceId)
  if (!root) throw new Error(`Library asset source is missing: ${descriptor.key}`)
  const roots = new Map([[root.id, root]])
  const visited = new Set<string>()
  const pending = [root.id]
  while (pending.length > 0) {
    const id = pending.pop()
    if (!id || visited.has(id)) continue
    visited.add(id)
    const node = revision.graph.getNode(id)
    if (!node) continue
    for (const childId of node.childIds) pending.push(childId)
    if (!node.componentId) continue
    const component = revision.graph.getNode(node.componentId)
    if (!component) continue
    let definitionRoot = component
    const parent = component.parentId ? revision.graph.getNode(component.parentId) : undefined
    if (parent?.type === 'COMPONENT_SET') definitionRoot = parent
    roots.set(definitionRoot.id, definitionRoot)
    pending.push(definitionRoot.id)
  }
  return [...roots.values()]
}

/**
 * A library layer's fields for its copy in another graph. An instance and a copy inside one keep
 * no record of where they came from in their file, as copies an instance makes keep none.
 */
export function libraryLayerProps(node: SceneNode): Partial<SceneNode> {
  return cloneNodeProps(node, node.componentId ?? (isInstanceLayerId(node.id) ? node.id : null))
}

/**
 * Copies library layer trees into `target` under `parentId`, recording each copy's id in
 * `mappedIds`. Trees copied together name the copies inside their instances after each other's
 * new layers, so the components an instance uses are copied in the same call.
 */
export function copyLibraryTrees(
  source: SceneGraph,
  target: SceneGraph,
  rootIds: readonly string[],
  parentId: string,
  mappedIds: Map<string, string>,
  props: (node: SceneNode) => Partial<SceneNode> = libraryLayerProps
): void {
  copyLayerTrees(source, target, rootIds, parentId, props, mappedIds)
}

/**
 * The library identity a copy of the revision layer `sourceId` carries as a definition: its
 * asset's, or, for a component other assets use, the component's own key.
 */
export function libraryDefinitionSource(
  revision: ComponentLibraryRevision,
  sourceId: string
): LibraryAssetSource | null {
  const descriptor = revision.manifest.assets.find((asset) => asset.sourceId === sourceId)
  const source = revision.graph.getNode(sourceId)
  const assetKey =
    descriptor?.key ??
    (source?.type === 'COMPONENT' || source?.type === 'COMPONENT_SET'
      ? (source.componentKey ?? source.sourceLibraryKey ?? source.publishId)
      : null)
  if (!assetKey) return null
  return {
    identity: {
      libraryId: revision.manifest.libraryId,
      assetKey,
      revisionId: revision.manifest.revisionId
    },
    sourceNodeId: sourceId,
    readOnly: true,
    ...(descriptor ? { contentHash: descriptor.contentHash } : {})
  }
}

function markDefinitions(
  graph: SceneGraph,
  revision: ComponentLibraryRevision,
  mappedIds: Map<string, string>
): void {
  remapCopiedReferences(graph, mappedIds, { followTextLinks: true })
  rememberPublishedContent(graph, mappedIds.values())
  for (const [sourceId, targetId] of mappedIds) {
    const target = graph.getNode(targetId)
    if (!target) continue
    graph.updateNode(targetId, {
      locked: true,
      librarySource: libraryDefinitionSource(revision, sourceId) ?? target.librarySource
    })
  }
}

export function materializeLibraryAsset(
  consumer: SceneGraph,
  revision: ComponentLibraryRevision,
  assetKey: string
): MaterializedLibraryAsset {
  const { libraryId, revisionId } = revision.manifest
  assertLibraryId(libraryId)
  assertLibraryAssetKey(assetKey)
  bindLibraryRevision(consumer, revision)
  const existing = findLibraryDefinition(consumer, libraryId, assetKey, revisionId)
  if (existing) {
    const component = assetComponent(consumer, existing)?.component
    if (!component) throw new Error(`Materialized asset has no component: ${assetKey}`)
    return {
      componentId: component.id,
      componentSetId: existing.type === 'COMPONENT_SET' ? existing.id : null,
      pageId: existing.parentId ?? consumer.rootId,
      created: false
    }
  }

  const descriptor = revision.manifest.assets.find((asset) => asset.key === assetKey)
  if (!descriptor)
    throw new Error(`Library asset not found: ${libraryAssetIdentityKey(libraryId, assetKey)}`)
  if (!isLibraryComponentAsset(descriptor))
    throw new Error(
      `Library asset is not a component: ${libraryAssetIdentityKey(libraryId, assetKey)}`
    )
  const page = getInternalLibraryPage(consumer)
  const mappedIds = new Map<string, string>()
  copyLibraryTrees(
    revision.graph,
    consumer,
    libraryDependencyRoots(revision, descriptor).map((root) => root.id),
    page.id,
    mappedIds
  )
  markDefinitions(consumer, revision, mappedIds)
  applyLibraryResources(
    consumer,
    mappedIds.values(),
    revision,
    [...mappedIds.keys()].flatMap((id) => revision.graph.getNode(id) ?? [])
  )

  const rootId = mappedIds.get(descriptor.sourceId)
  const root = rootId ? consumer.getNode(rootId) : undefined
  if (!root) throw new Error(`Failed to materialize library asset: ${assetKey}`)
  const component = assetComponent(consumer, root)?.component
  if (!component) throw new Error(`Library asset has no component: ${assetKey}`)
  return {
    componentId: component.id,
    componentSetId: root.type === 'COMPONENT_SET' ? root.id : null,
    pageId: page.id,
    created: true
  }
}
