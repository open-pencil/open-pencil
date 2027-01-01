import { omit, sortBy, uniqBy } from 'es-toolkit'

import { SceneGraph, type SceneNode, type VariableCollection } from '@open-pencil/scene-graph'
import { standardStyleName } from '@open-pencil/scene-graph/font-style'
import { copyImages } from '@open-pencil/scene-graph/images'
import {
  findInstanceAncestor,
  instanceLayerId,
  instanceScope,
  parseInstanceLayerId,
  pathStartsWith,
  publishedReferences
} from '@open-pencil/scene-graph/instances'
import { mapInteractionReferences, SCREEN_DEFAULTS } from '@open-pencil/scene-graph/interactions'
import { contentPluginData } from '@open-pencil/scene-graph/plugin-data'
import { ownsSlotContent, slotScope } from '@open-pencil/scene-graph/slots'
import {
  copyVariableTables,
  layerDependencies,
  remapCopiedReferences,
  variableDependencies
} from '@open-pencil/scene-graph/transfer'

import {
  existingAssetKey,
  libraryAssetKey,
  libraryCollectionAsset,
  libraryLayerAsset,
  publishableLibraryCollections,
  publishableLibraryRoots,
  publishableLibraryStyles
} from './asset-keys'
import { contentHash } from './hash'
import { copyLibraryTrees, libraryLayerProps } from './materialize'
import type { LibraryAssetDescriptor, PortableLibrarySnapshot } from './types'

const VOLATILE_NODE_FIELDS = new Set([
  'id',
  'parentId',
  'childIds',
  'source',
  'instanceOverrides',
  'componentPropertyAssignments',
  'textPicture',
  // Caches measured from the fonts at hand, which a FIG round trip writes or leaves out by them.
  'derivedTextGlyphs',
  'derivedTextHeight',
  'derivedLayout',
  'librarySource',
  'libraryLayerId'
])

/**
 * The layers `rootIds` hold and the components their instances use. A variant comes with its
 * whole component set, the asset a consumer updates and switches the instance's variant within.
 */
function collectNodeClosure(graph: SceneGraph, rootIds: string[]): Set<string> {
  const ids = new Set<string>()
  const pending = [...rootIds]
  while (pending.length > 0) {
    const id = pending.pop()
    if (!id || ids.has(id)) continue
    const node = graph.getNode(id)
    if (!node) continue
    ids.add(id)
    for (const childId of node.childIds) pending.push(childId)
    if (!node.componentId) continue
    const component = graph.getNode(node.componentId)
    const parent = component?.parentId ? graph.getNode(component.parentId) : undefined
    pending.push(parent?.type === 'COMPONENT_SET' ? parent.id : node.componentId)
  }
  return ids
}

/**
 * The layer of the component `owner` shows that `node` copies into it, if it is a copy: the rest
 * of its path below the instance, which names a layer of that component or a copy inside it.
 */
function copiedLayerId(source: SceneGraph, owner: SceneNode, node: SceneNode): string | undefined {
  const slot = node.parentId ? slotScope(source, node.parentId) : undefined
  // Content an instance's slot holds is the instance's own, not a copy of its component.
  if (slot?.kind === 'slot' && ownsSlotContent(source, slot.frame, slot.propertyId))
    return undefined
  const address = parseInstanceLayerId(node.id)
  const { owner: outermost, prefix } = instanceScope(owner)
  if (address?.owner !== outermost) return undefined
  if (!pathStartsWith(address.path, prefix)) return undefined
  const [first, ...rest] = address.path.slice(prefix.length)
  if (!first) return undefined
  return rest.length === 0 ? first : instanceLayerId(first, rest)
}

/**
 * The identity each layer of `source` keeps across revisions: its id in the source document, or,
 * for a layer an instance copies from its component, which a document rebuilds on every load, the
 * identities of the instance and of the component layer it copies. With `keepCarried`, a layer
 * copied from a revision keeps the identity it carries; in any other document an instance copy
 * carries its component's, which is not its own.
 */
function layerIdentities(source: SceneGraph, keepCarried: boolean): (node: SceneNode) => string {
  const known = new Map<string, string>()
  const identify = (node: SceneNode): string => {
    const cached = known.get(node.id)
    if (cached) return cached
    const owner = node.parentId ? findInstanceAncestor(source, node.parentId) : undefined
    const copiedId = owner ? copiedLayerId(source, owner, node) : undefined
    const copied = copiedId ? source.getNode(copiedId) : undefined
    const kept = keepCarried ? node.libraryLayerId : null
    const identity =
      kept ??
      (owner && copied ? `${identify(owner)}/${identify(copied)}` : (node.source.id ?? node.id))
    known.set(node.id, identity)
    return identity
  }
  return identify
}

/**
 * A revision's graph: the published components with the components they use, the published
 * styles and the styles those use, and the variables, collections, and images all of them need.
 * `assetIds` limits what is published, in its order; every publishable component, style, and
 * collection by default. Variables and collections keep their IDs, which are the source
 * document's own.
 */
export function extractLibrarySnapshot(
  source: SceneGraph,
  assetIds?: string[],
  keepLayerIdentities = false
): PortableLibrarySnapshot {
  // A revision lists its assets in the order asked for, so republishing keeps the file's order.
  const order = assetIds ? new Map(assetIds.map((id, index) => [id, index])) : null
  const pick = <T extends { id: string }>(items: T[]): T[] =>
    order
      ? sortBy(
          items.filter((item) => order.has(item.id)),
          [(item) => order.get(item.id) ?? order.size]
        )
      : items
  const roots = pick(publishableLibraryRoots(source))
  const publishedStyles = pick(publishableLibraryStyles(source))
  const publishedCollections = pick(publishableLibraryCollections(source))
  const closure = collectNodeClosure(
    source,
    roots.map((node) => node.id)
  )
  const dependencies = layerDependencies(source, [
    ...[...closure].flatMap((id) => source.getNode(id) ?? []),
    ...publishedStyles
  ])
  const styles = uniqBy([...publishedStyles, ...dependencies.styles], (node) => node.id)
  const snapshot = new SceneGraph()
  const page = snapshot.getPages()[0]
  page.name = 'Library definitions'
  page.internalOnly = true
  const closureRoots = [...closure]
    .map((id) => source.getNode(id))
    .filter((node): node is SceneNode =>
      Boolean(node && (!node.parentId || !closure.has(node.parentId)))
    )
  const identify = layerIdentities(source, keepLayerIdentities)
  const mappedIds = new Map<string, string>()
  copyLibraryTrees(
    source,
    snapshot,
    [...closureRoots, ...styles].map((root) => root.id),
    page.id,
    mappedIds,
    (node) => ({
      ...libraryLayerProps(node),
      // A behaviour or other plugin content belongs to the asset; where it came from does not.
      pluginData: contentPluginData(node.pluginData),
      componentPropertyReferences: publishedReferences(source, node),
      libraryLayerId: identify(node)
    })
  )
  for (const [sourceId, targetId] of mappedIds)
    if (sourceId === targetId) throw new Error('Snapshot IDs must be remapped')
  remapCopiedReferences(snapshot, mappedIds, { followTextLinks: true })

  // A published collection brings all its variables, and they the variables they alias.
  const published = variableDependencies(
    source,
    publishedCollections.flatMap((collection) => collection.variableIds)
  )
  copyVariableTables(
    snapshot,
    new Set([...dependencies.variables, ...published.variables]),
    new Set([
      ...dependencies.collections,
      ...published.collections,
      ...publishedCollections.map((collection) => collection.id)
    ]),
    () => [source]
  )
  copyImages(source.images, snapshot.images, dependencies.images)
  const mapped = (node: SceneNode): SceneNode[] => {
    const id = mappedIds.get(node.id)
    const copy = id ? snapshot.getNode(id) : undefined
    return copy ? [copy] : []
  }
  return {
    graph: snapshot,
    assetRoots: [...roots, ...publishedStyles].flatMap(mapped),
    collections: publishedCollections.flatMap(
      (collection) => snapshot.variableCollections.get(collection.id) ?? []
    )
  }
}

/**
 * Interactions compared by the layers they go to as every revision names them, since a layer's own
 * ID changes between revisions. None is left out, as in revisions from before layers had any.
 */
function libraryInteractions(graph: SceneGraph, { interactions }: SceneNode): unknown {
  if (interactions.length === 0) return undefined
  return mapInteractionReferences(interactions, {
    target: (id) => graph.getNode(id)?.libraryLayerId ?? id
  })
}

const isScreenField = (key: string): key is keyof typeof SCREEN_DEFAULTS => key in SCREEN_DEFAULTS

/** A field as an asset's content compares it. */
function libraryField(graph: SceneGraph, node: SceneNode, key: string, value: unknown): unknown {
  // Plugin content such as a behaviour is part of the asset; its bookkeeping is not.
  if (key === 'pluginData') return contentPluginData(node.pluginData)
  if (key === 'fontStyle') return libraryStyleName(node)
  if (key === 'interactions') return libraryInteractions(graph, node)
  // Left out as designed, as in revisions from before layers had them.
  if (isScreenField(key) && value === SCREEN_DEFAULTS[key]) return undefined
  return normalizedLibraryField(key, value)
}

/**
 * The face a text's name names, compared as a name: a file writes the name the text left to its
 * weight and slant, and spells some as Figma's fonts do ("Semi Bold" for "SemiBold").
 */
function libraryStyleName(node: SceneNode): string {
  return (node.fontStyle ?? standardStyleName(node.fontWeight, node.italic))
    .toLowerCase()
    .replace(/\s+/gu, '')
}

function normalizedLibraryField(key: string, value: unknown): unknown {
  if (key === 'lineHeight' && (value === null || value === 17)) return null
  if (
    key === 'fontFeatures' &&
    Array.isArray(value) &&
    (value.length === 0 ||
      JSON.stringify(value) ===
        JSON.stringify([
          { tag: 'LIGA', enabled: true },
          { tag: 'CALT', enabled: true }
        ]))
  ) {
    return []
  }
  if (key === 'fills' && Array.isArray(value)) {
    return value.map((paint) => {
      if (!paint || typeof paint !== 'object' || Array.isArray(paint)) return paint
      return Object.fromEntries(
        Object.entries(paint).filter(
          ([field, fieldValue]) => !(field === 'blendMode' && fieldValue === 'NORMAL')
        )
      )
    })
  }
  return value
}

/**
 * The asset an instance of `component` depends on. A variant is not published on its own: the set
 * is the asset a library lists and a consumer updates, so a variant with no key of its own takes
 * the set's. One that already has a key keeps it, as does every component outside a set, so a
 * library that already published under that key keeps the same content hash.
 */
function instanceDependencyKey(graph: SceneGraph, component: SceneNode): string {
  if (!existingAssetKey(component)) {
    const parent = component.parentId ? graph.getNode(component.parentId) : undefined
    if (parent?.type === 'COMPONENT_SET') return libraryAssetKey(parent)
  }
  return libraryAssetKey(component)
}

export function canonicalLibraryNode(
  graph: SceneGraph,
  node: SceneNode,
  dependencyStack = new Set<string>()
): unknown {
  const visualFields = Object.fromEntries(
    Object.entries(node)
      .filter(
        ([key]) =>
          !VOLATILE_NODE_FIELDS.has(key) &&
          key !== 'componentId' &&
          key !== 'instanceIndex' &&
          key !== 'name' &&
          key !== 'symbolDescription'
      )
      .map(([key, value]) => [key, libraryField(graph, node, key, value)])
  )
  const component = node.componentId ? graph.getNode(node.componentId) : undefined
  const dependencyKey =
    component?.type === 'COMPONENT' || component?.type === 'COMPONENT_SET'
      ? instanceDependencyKey(graph, component)
      : null
  const dependency =
    component && dependencyKey && !dependencyStack.has(component.id)
      ? canonicalLibraryNode(graph, component, new Set([...dependencyStack, component.id]))
      : null
  return {
    ...visualFields,
    componentKey: dependencyKey,
    componentDependency: dependency,
    children: node.childIds.flatMap((id) => {
      const child = graph.getNode(id)
      return child ? [canonicalLibraryNode(graph, child, dependencyStack)] : []
    })
  }
}

/**
 * A collection as its content compares it: its modes and its variables in order, aliases and
 * modes named by their IDs, which a library's revisions share.
 */
export function canonicalLibraryCollection(
  graph: SceneGraph,
  collection: VariableCollection
): unknown {
  return {
    ...omit(collection, ['id', 'name', 'key', 'version', 'variableIds', 'pluginData']),
    pluginData: contentPluginData(collection.pluginData ?? []),
    variables: collection.variableIds.flatMap((id) => {
      const variable = graph.variables.get(id)
      if (!variable) return []
      return [
        {
          ...omit(variable, ['collectionId', 'key', 'version', 'pluginData']),
          pluginData: contentPluginData(variable.pluginData ?? [])
        }
      ]
    })
  }
}

export async function describeSnapshotAssets(
  snapshot: PortableLibrarySnapshot
): Promise<LibraryAssetDescriptor[]> {
  const nodes = snapshot.assetRoots.map(async (node) => ({
    ...libraryLayerAsset(node),
    contentHash: await contentHash(canonicalLibraryNode(snapshot.graph, node, new Set([node.id])))
  }))
  const collections = snapshot.collections.map(async (collection) => ({
    ...libraryCollectionAsset(collection),
    contentHash: await contentHash(canonicalLibraryCollection(snapshot.graph, collection))
  }))
  return Promise.all([...nodes, ...collections])
}
