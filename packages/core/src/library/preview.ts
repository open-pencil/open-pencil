import { compact, uniq } from 'es-toolkit/array'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { resolveComponentPropertyValue } from '@open-pencil/scene-graph/components'
import { cloneNodeProps } from '@open-pencil/scene-graph/copy'
import { getNodeExplicitVariableModeId } from '@open-pencil/scene-graph/variables'

import { reapplyInstanceComponentProperties } from '#core/editor/components/properties'
import { getPageBackgrounds, pageSourceWithBackgrounds } from '#core/figma-api/page-backgrounds'
import { extractPageContext, findPageId } from '#core/io/subgraph'
import { computeAllLayouts } from '#core/layout'

import { isLibraryComponentAsset } from './asset-keys'
import { libraryDependencyRoots } from './materialize'
import type { ComponentLibraryRevision } from './types'
import { libraryAssetKeyForComponent } from './update/instances'
import { assetComponent } from './variants'

export interface LibraryUpdatePreview {
  graph: SceneGraph
  currentNodeId: string
  updatedNodeId: string
  fallback: boolean
}

function copyPreviewDefinitions(
  source: SceneGraph,
  target: SceneGraph,
  components: SceneNode[],
  pageId: string
): Map<string, string> {
  const mapped = new Map<string, string>()
  const copy = (node: SceneNode, parentId: string): string => {
    const existing = mapped.get(node.id)
    if (existing) return existing
    const created = target.createNode(node.type, parentId, cloneNodeProps(node, node.componentId))
    mapped.set(node.id, created.id)
    for (const child of source.getChildren(node.id)) copy(child, created.id)
    return created.id
  }
  for (const component of components) copy(component, pageId)
  for (const [sourceId, targetId] of mapped) {
    const componentId = source.getNode(sourceId)?.componentId
    const remapped = componentId ? mapped.get(componentId) : null
    if (remapped) target.updateNode(targetId, { componentId: remapped })
  }
  return mapped
}

function consumerDependencyRoots(graph: SceneGraph, component: SceneNode): SceneNode[] {
  const roots = new Map([[component.id, component]])
  const visited = new Set<string>()
  const pending = [component.id]
  while (pending.length > 0) {
    const id = pending.pop()
    if (!id || visited.has(id)) continue
    visited.add(id)
    const node = graph.getNode(id)
    if (!node) continue
    for (const childId of node.childIds) pending.push(childId)
    if (!node.componentId) continue
    const dependency = graph.getNode(node.componentId)
    if (!dependency) continue
    const parent = dependency.parentId ? graph.getNode(dependency.parentId) : undefined
    const root = parent?.type === 'COMPONENT_SET' ? parent : dependency
    roots.set(root.id, root)
    pending.push(root.id)
  }
  return [...roots.values()]
}

function propertyDefinitions(graph: SceneGraph, component: SceneNode) {
  const parent = component.parentId ? graph.getNode(component.parentId) : null
  return [
    ...(parent?.type === 'COMPONENT_SET' ? parent.componentPropertyDefinitions : []),
    ...component.componentPropertyDefinitions
  ]
}

function createPreviewInstance(
  graph: SceneGraph,
  pageId: string,
  componentId: string,
  source: SceneNode
): string {
  const instance = graph.createInstance(componentId, pageId, {
    ...cloneNodeProps(source, componentId),
    componentId,
    x: 0,
    y: 0
  })
  if (!instance) throw new Error('Preview instance could not be created')
  return instance.id
}

export function createLibraryUpdatePreview(
  consumer: SceneGraph,
  instanceId: string,
  latest: ComponentLibraryRevision
): LibraryUpdatePreview {
  const instance = consumer.getNode(instanceId)
  if (instance?.type !== 'INSTANCE' || !instance.componentId)
    throw new Error('Linked instance not found')
  const currentComponent = consumer.getNode(instance.componentId)
  if (!currentComponent) throw new Error('Linked component not found')
  const assetKey = libraryAssetKeyForComponent(consumer, currentComponent.id)
  if (!assetKey) throw new Error('Linked library asset not found')
  const descriptor = latest.manifest.assets.find((asset) => asset.key === assetKey)
  const root = descriptor ? latest.graph.getNode(descriptor.sourceId) : undefined
  const target = root ? assetComponent(latest.graph, root, currentComponent) : undefined
  if (!target) throw new Error('Updated library component not found')
  const updatedComponent = target.component

  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const latestRoots = latest.manifest.assets
    .filter(isLibraryComponentAsset)
    .flatMap((descriptor) => libraryDependencyRoots(latest, descriptor))
  const currentRoots = consumerDependencyRoots(consumer, currentComponent)
  const currentMapped = copyPreviewDefinitions(consumer, graph, currentRoots, page.id)
  const currentComponentId = currentMapped.get(currentComponent.id)
  if (!currentComponentId) throw new Error('Current preview definition could not be copied')
  const latestMapped = copyPreviewDefinitions(latest.graph, graph, latestRoots, page.id)
  const updatedComponentId = latestMapped.get(updatedComponent.id)
  if (!updatedComponentId) throw new Error('Updated preview definition could not be copied')
  graph.updateNode(currentComponentId, {
    componentPropertyDefinitions: propertyDefinitions(consumer, currentComponent)
  })
  graph.updateNode(updatedComponentId, {
    componentPropertyDefinitions: propertyDefinitions(latest.graph, updatedComponent)
  })
  const currentNodeId = createPreviewInstance(graph, page.id, currentComponentId, instance)
  const updatedNodeId = createPreviewInstance(graph, page.id, updatedComponentId, instance)
  reapplyInstanceComponentProperties({ graph }, currentNodeId)
  reapplyInstanceComponentProperties({ graph }, updatedNodeId)
  graph.updateNode(currentComponentId, { internalOnly: true })
  graph.updateNode(updatedComponentId, { internalOnly: true })
  return { graph, currentNodeId, updatedNodeId, fallback: target.fallback }
}

export interface ComponentPreview {
  /** The source's page context of the component, under the source's own IDs. */
  graph: SceneGraph
  /**
   * The page the instance is alone on, so a canvas shows it and nothing else, drawn on the color
   * and in the variable modes of the page it comes from.
   */
  pageId: string
  instanceId: string
}

/** What the page a preview's instance is alone on is called. */
const STAGE_PAGE_NAME = 'Preview'

/**
 * Adds the page a preview's instance is shown alone on: the backgrounds of the page it comes
 * from, kept as stored, and the mode each collection resolves to where it is placed, so it draws
 * as it does there. A removed mode a layer still names is passed over, as resolution passes it.
 */
function addStagePage(source: SceneGraph, graph: SceneGraph, placeId: string): SceneNode {
  const stage = graph.addPage(STAGE_PAGE_NAME)
  const place = source.getNode(placeId)
  const pageId = place?.type === 'CANVAS' ? place.id : findPageId(source, placeId)
  const page = pageId ? source.getNode(pageId) : undefined
  // A layer may name a collection the graph has not loaded, which resolution still honours.
  const named = new Set(source.variableCollections.keys())
  for (let node = place; node; node = source.getNode(node.parentId ?? '')) {
    for (const collectionId of Object.keys(node.variableModes)) named.add(collectionId)
    if (node.type === 'CANVAS') break
  }
  const variableModes: Record<string, string> = {}
  for (const collectionId of named) {
    const modeId = getNodeExplicitVariableModeId(source, placeId, collectionId)
    if (modeId) variableModes[collectionId] = modeId
  }
  graph.updateNode(stage.id, {
    variableModes,
    ...(page ? { source: pageSourceWithBackgrounds(stage, getPageBackgrounds(page)) } : {})
  })
  return stage
}

/** The components the swap properties of `root` and its variants prefer, by node ID or key. */
function preferredComponents(source: SceneGraph, root: SceneNode): SceneNode[] {
  const values = [root, ...source.getChildren(root.id)].flatMap((node) =>
    node.componentPropertyDefinitions.flatMap((definition) => definition.preferredValues ?? [])
  )
  return compact(uniq(values).map((value) => resolveComponentPropertyValue(source, value)))
}

export interface ComponentPreviewOptions {
  /** More components or sets to bring along, such as the choices a slot may take. */
  include?: Iterable<string>
  /**
   * An instance of the component in `source` to try out instead of a new one: it comes along as
   * it is, with its property values, overrides, swap choices, and slot content.
   */
  instanceId?: string
}

/**
 * The page context of a component's set, with every variant, everything its layers use, the
 * components its swap properties prefer, and any `include`d ones, plus one instance of it, or the
 * given instance itself. Nodes keep their source IDs, so a value read in the preview names the
 * same layer in `source`; property changes on the instance try the component out without
 * touching `source`.
 */
export function createComponentPreview(
  source: SceneGraph,
  componentId: string,
  { include = [], instanceId }: ComponentPreviewOptions = {}
): ComponentPreview {
  const component = source.getNode(componentId)
  if (component?.type !== 'COMPONENT') throw new Error('Preview component not found')
  const parent = component.parentId ? source.getNode(component.parentId) : undefined
  const root = parent?.type === 'COMPONENT_SET' ? parent : component
  const pageId = findPageId(source, root.id) ?? source.rootId
  const explored = instanceId ? source.getNode(instanceId) : undefined
  if (instanceId && explored?.type !== 'INSTANCE') throw new Error('Preview instance not found')
  const extras = [
    ...preferredComponents(source, root).map((node) => node.id),
    ...[...include].filter((id) => {
      const type = source.getNode(id)?.type
      return type === 'COMPONENT' || type === 'COMPONENT_SET'
    })
  ]
  // The source's own variables and images serve it: trying properties out never changes them.
  const graph = extractPageContext(
    source,
    pageId,
    uniq([root.id, ...extras, ...(explored ? [explored.id] : [])]),
    { componentSets: true, shareTables: true }
  )
  if (explored) {
    // The copy is the preview's own, so it moves onto the stage as it is, values and content
    // included, at the size it has where it is.
    const stage = addStagePage(source, graph, explored.parentId ?? explored.id)
    graph.reparentNode(explored.id, stage.id)
    graph.updateNode(explored.id, { x: 0, y: 0 })
    return { graph, pageId: stage.id, instanceId: explored.id }
  }
  const stage = addStagePage(source, graph, root.id)
  const instance = graph.createInstance(component.id, stage.id, { x: 0, y: 0 })
  if (!instance) throw new Error('Preview instance could not be created')
  return { graph, pageId: stage.id, instanceId: instance.id }
}

/**
 * Shows another variant of its set on the preview's instance, in one step, so a variant whose
 * values differ in several properties is reached even where no variant lies between them, and
 * lays the instance out again.
 */
export function showPreviewVariant(preview: ComponentPreview, variantId: string): boolean {
  const { graph, instanceId } = preview
  const instance = graph.getNode(instanceId)
  const variant = graph.getNode(variantId)
  const current = instance?.componentId ? graph.getNode(instance.componentId) : undefined
  if (variant?.type !== 'COMPONENT' || !current || current.parentId !== variant.parentId)
    return false
  if (current.id === variant.id) return false
  graph.swapInstanceComponent(instanceId, variant.id)
  reapplyInstanceComponentProperties({ graph }, instanceId)
  computeAllLayouts(graph, instanceId)
  return true
}
