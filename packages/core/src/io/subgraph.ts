import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { copyImages } from '@open-pencil/scene-graph/images'
import { cloneInstanceOverrideState } from '@open-pencil/scene-graph/instances/overrides'
import {
  createPatternSourceLookup,
  resolvedPatternSourceIds
} from '@open-pencil/scene-graph/paints'
import {
  copyVariableTables,
  layerDependencies,
  type LayerDependencies
} from '@open-pencil/scene-graph/transfer'

import type { ExportTarget } from './types'

export interface ExtractOptions {
  /** Every variant of an instance's set, not only its main component, so it can switch variant. */
  componentSets?: boolean
  /**
   * Use the source's variables, collections, and images instead of copies, for a read-only view
   * rebuilt often, such as preview's. A copy may change its tables without touching the source.
   */
  shareTables?: boolean
  /**
   * Use the source's layers instead of copies wherever the extracted graph keeps them as they
   * are, for a graph that is drawn and then dropped. The root, pages, the layers in `ownLayers`,
   * and those whose parent or children the extraction trims get shallow copies, so changing one's
   * own fields leaves the source alone; nothing may change a shared layer or a value inside one.
   */
  shareNodes?: boolean
  /** Layers always copied when `shareNodes` is set, such as the ones a raster export places. */
  ownLayers?: ReadonlySet<string>
  /**
   * Copy only the extracted layers and what is inside them, and use the source's own layers for
   * the components they show, for a graph whose instances switch variant often, such as preview's.
   * Nothing may change a component in it, or write into a value a copied layer holds.
   */
  shareComponents?: boolean
}

export interface ExtractedGraph {
  graph: SceneGraph
  pageId: string | null
  nodeIds: string[]
}

/** What a copy of part of a document holds, found once however many copies are made of it. */
interface ExtractionPlan {
  source: SceneGraph
  /** The layers copied, each after the layers above it. */
  ids: ReadonlySet<string>
  dependencies: LayerDependencies
  options: ExtractOptions
}

function planExtraction(
  source: SceneGraph,
  ids: ReadonlySet<string>,
  options: ExtractOptions = {}
): ExtractionPlan {
  const dependencies = layerDependencies(
    source,
    [...ids].flatMap((id) => source.getNode(id) ?? [])
  )
  const copied = new Set([...ids, ...dependencies.styles.map((style) => style.id)])
  return { source, ids: new Set(byDepth(source, copied)), dependencies, options }
}

function cloneIntoGraph(
  source: SceneGraph,
  ids: ReadonlySet<string>,
  options: ExtractOptions = {}
): SceneGraph {
  return copyPlanned(planExtraction(source, ids, options))
}

function copyPlanned({ source, ids, dependencies, options }: ExtractionPlan): SceneGraph {
  const graph = new SceneGraph()
  graph.rootId = source.rootId
  graph.nodes = new Map()
  graph.images = new Map()
  graph.variables = new Map()
  graph.variableCollections = new Map()
  graph.figKiwiVersion = source.figKiwiVersion
  graph.figSchemaDeflated = source.figSchemaDeflated
  graph.documentColorSpace = source.documentColorSpace
  graph.documentKind = source.documentKind

  for (const id of ids) {
    const node = source.getNode(id)
    if (!node) continue
    const copy = layerIn(source, node, ids, options)
    graph.nodes.set(id, copy)
    // Syncing and swapping find an instance through its component's index.
    if (copy.type === 'INSTANCE' && copy.componentId) {
      const instances = graph.instanceIndex.get(copy.componentId) ?? new Set<string>()
      instances.add(id)
      graph.instanceIndex.set(copy.componentId, instances)
    }
    if (copy.type === 'CONNECTOR') graph.connectorIds.add(id)
  }

  if (options.shareTables) {
    graph.images = source.images
    graph.variables = source.variables
    graph.variableCollections = source.variableCollections
  } else copyReferencedTables(source, graph, dependencies)

  graph.clearAbsPosCache()
  return graph
}

/** The images and variables the copied layers use, with their collections, copied in. */
function copyReferencedTables(
  source: SceneGraph,
  graph: SceneGraph,
  { images, variables, collections }: LayerDependencies
): void {
  copyImages(source.images, graph.images, images)
  copyVariableTables(graph, variables, collections, () => [source])
}

/** `ids` from the root down, each after the layers above it. */
function byDepth(source: SceneGraph, ids: ReadonlySet<string>): string[] {
  const depths = new Map<string, number>()
  for (const id of ids)
    depths.set(id, id === source.rootId ? -1 : depthOf(source, source.getNode(id)))
  return [...ids].sort((a, b) => (depths.get(a) ?? 0) - (depths.get(b) ?? 0))
}

/**
 * `node` as the extracted graph holds it, under the parent and over the children among `ids`: a
 * copy, or the source's own layer when `shareNodes` or `shareComponents` shares it and the
 * extraction keeps it as it is.
 */
function layerIn(
  source: SceneGraph,
  node: SceneNode,
  ids: ReadonlySet<string>,
  { shareNodes = false, shareComponents = false, ownLayers }: ExtractOptions
): SceneNode {
  const isRoot = node.id === source.rootId
  // A layer whose parent is left out hangs from the root.
  let parentId: string | null = null
  if (!isRoot) parentId = node.parentId && ids.has(node.parentId) ? node.parentId : source.rootId
  const childIds = node.childIds.filter((childId) => ids.has(childId))
  const restructured = parentId !== node.parentId || childIds.length !== node.childIds.length
  const shares = shareNodes || shareComponents
  if (shares && !isRoot && !restructured && node.type !== 'CANVAS' && !ownLayers?.has(node.id))
    return node
  if (shareNodes) return { ...node, parentId, childIds }
  const copy = shareComponents ? shallowCopy(node) : structuredClone(node)
  copy.parentId = parentId
  copy.childIds = childIds
  return copy
}

/**
 * A copy that shares the values inside `node`, for layers that change often: an edit gives a layer
 * new values rather than writing into the ones it has, except for what an instance overrides and
 * what the layer was read from, which get their own.
 */
function shallowCopy(node: SceneNode): SceneNode {
  return {
    ...node,
    source: { ...node.source },
    instanceOverrides: cloneInstanceOverrideState(node.instanceOverrides)
  }
}

function depthOf(source: SceneGraph, node: ReturnType<SceneGraph['getNode']>): number {
  let depth = 0
  let current = node
  while (current?.parentId) {
    depth += 1
    current = source.getNode(current.parentId)
  }
  return depth
}

function collectDescendants(
  source: SceneGraph,
  id: string,
  out: Set<string>,
  expanded: Set<string>
) {
  if (expanded.has(id)) {
    return
  }
  expanded.add(id)
  out.add(id)
  const node = source.getNode(id)
  if (!node) {
    return
  }
  for (const childId of node.childIds) {
    collectDescendants(source, childId, out, expanded)
  }
}

function collectAncestors(source: SceneGraph, id: string, out: Set<string>) {
  let current = source.getNode(id)
  while (current?.parentId) {
    out.add(current.parentId)
    current = source.getNode(current.parentId)
  }
}

function resolveInstanceComponentId(source: SceneGraph, componentId: string): string {
  const seen = new Set<string>()
  let currentId = componentId
  while (!seen.has(currentId)) {
    seen.add(currentId)
    const node = source.getNode(currentId)
    if (node?.type !== 'INSTANCE' || !node.componentId) return currentId
    currentId = node.componentId
  }
  return componentId
}

function collectComponentDependencies(
  source: SceneGraph,
  ids: Set<string>,
  expanded: Set<string>,
  { componentSets = false }: ExtractOptions = {}
) {
  const findPatternSource = createPatternSourceLookup(source)
  let changed = true
  while (changed) {
    changed = false
    for (const id of Array.from(ids)) {
      const node = source.getNode(id)
      if (!node) {
        continue
      }
      for (const dependency of nodeDependencies(source, node, componentSets, findPatternSource)) {
        if (expanded.has(dependency)) {
          continue
        }
        const before = ids.size
        collectAncestors(source, dependency, ids)
        collectDescendants(source, dependency, ids, expanded)
        changed ||= ids.size !== before
      }
    }
  }
}

function nodeDependencies(
  source: SceneGraph,
  node: SceneNode,
  componentSets: boolean,
  findPatternSource: (sourceId: string) => SceneNode | null
): string[] {
  const patterns = resolvedPatternSourceIds(node, findPatternSource)
  if (node.type !== 'INSTANCE' || !node.componentId) {
    return patterns
  }
  const componentId = resolveInstanceComponentId(source, node.componentId)
  const component = source.getNode(componentId)
  const set = component?.parentId ? source.getNode(component.parentId) : undefined
  const dependency = componentSets && set?.type === 'COMPONENT_SET' ? set.id : componentId
  return [dependency, ...patterns]
}

export function findPageId(source: SceneGraph, nodeId: string): string | null {
  let current = source.getNode(nodeId)
  while (current?.parentId) {
    const parent = source.getNode(current.parentId)
    if (!parent) return null
    if (parent.type === 'CANVAS') return parent.id
    current = parent
  }
  return current?.type === 'CANVAS' ? current.id : null
}

/** The page child containing `nodeId`, or the node itself when it is a page child. */
export function findPageChildId(source: SceneGraph, nodeId: string): string | null {
  let current = source.getNode(nodeId)
  while (current?.parentId) {
    const parent = source.getNode(current.parentId)
    if (parent?.type === 'CANVAS') return current.id
    current = parent
  }
  return null
}

function ancestorChain(source: SceneGraph, id: string): string[] {
  const chain: string[] = []
  let current = source.getNode(id)
  while (current?.parentId) {
    chain.push(current.parentId)
    current = source.getNode(current.parentId)
  }
  return chain.reverse()
}

function collectSelectionIds(
  source: SceneGraph,
  nodeIds: string[],
  options: ExtractOptions = {}
): Set<string> {
  const ids = new Set<string>([source.rootId])
  const expanded = new Set<string>()
  const pageIds = new Set<string>()

  for (const nodeId of nodeIds) {
    const node = source.getNode(nodeId)
    if (!node) continue
    for (const ancestorId of ancestorChain(source, nodeId)) {
      ids.add(ancestorId)
      const ancestor = source.getNode(ancestorId)
      if (ancestor?.type === 'CANVAS') pageIds.add(ancestorId)
    }
    collectDescendants(source, nodeId, ids, expanded)
  }

  for (const pageId of pageIds) {
    ids.add(pageId)
  }

  collectComponentDependencies(source, ids, expanded, options)
  return ids
}

function pageNodeIds(source: SceneGraph, pageId: string): Set<string> {
  const ids = new Set<string>([source.rootId])
  const expanded = new Set<string>()
  collectDescendants(source, pageId, ids, expanded)
  collectComponentDependencies(source, ids, expanded)
  return ids
}

function rootNodeIds(source: SceneGraph): Set<string> {
  const ids = new Set<string>()
  for (const node of source.nodes.values()) {
    ids.add(node.id)
  }
  return ids
}

/** Clone `pageId` with only the subtrees of `nodeIds` (none keeps an empty page) and their dependencies. */
export function extractPageContext(
  source: SceneGraph,
  pageId: string,
  nodeIds: string[],
  options: ExtractOptions = {}
): SceneGraph {
  return pageContextCopies(source, pageId, nodeIds, options)()
}

/**
 * `extractPageContext` for a page context copied again and again while `source` stays as it is,
 * such as once per state preview shows: what the copies hold is found once.
 */
export function pageContextCopies(
  source: SceneGraph,
  pageId: string,
  nodeIds: string[],
  options: ExtractOptions = {}
): () => SceneGraph {
  const ids = collectSelectionIds(source, nodeIds, options)
  ids.add(pageId)
  const ownLayers = new Set(options.ownLayers)
  if (options.shareComponents) {
    const expanded = new Set<string>()
    for (const nodeId of nodeIds) {
      // Laying the layers out again may write to what holds them, such as the deck around a slide.
      collectAncestors(source, nodeId, ownLayers)
      collectDescendants(source, nodeId, ownLayers, expanded)
    }
  }
  const plan = planExtraction(source, ids, { ...options, ownLayers })
  return () => copyPlanned(plan)
}

export function extractExportGraph(
  source: SceneGraph,
  target: ExportTarget,
  options: Pick<ExtractOptions, 'shareNodes'> = {}
): ExtractedGraph {
  switch (target.scope) {
    case 'document': {
      const graph = cloneIntoGraph(source, rootNodeIds(source))
      return {
        graph,
        pageId: graph.getPages()[0]?.id ?? null,
        nodeIds: graph.getPages()[0]?.childIds ?? []
      }
    }
    case 'page': {
      const graph = cloneIntoGraph(source, pageNodeIds(source, target.pageId))
      const page = graph.getNode(target.pageId)
      return {
        graph,
        pageId: page?.id ?? null,
        nodeIds: page?.childIds ?? []
      }
    }
    case 'selection': {
      const graph = cloneIntoGraph(source, collectSelectionIds(source, target.nodeIds), {
        ...options,
        ownLayers: new Set(target.nodeIds)
      })
      const firstId = target.nodeIds[0]
      const first = firstId ? source.getNode(firstId) : undefined
      const pageId = first
        ? (ancestorChain(source, first.id).find((id) => source.getNode(id)?.type === 'CANVAS') ??
          null)
        : null
      return {
        graph,
        pageId,
        nodeIds: target.nodeIds.filter((id) => graph.getNode(id) !== undefined)
      }
    }
    case 'node':
      return extractExportGraph(source, { scope: 'selection', nodeIds: [target.nodeId] })
    default:
      return extractExportGraph(source, { scope: 'document' })
  }
}
