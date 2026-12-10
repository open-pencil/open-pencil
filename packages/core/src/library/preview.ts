import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { cloneNodeProps } from '@open-pencil/scene-graph/copy'
import { copyImages } from '@open-pencil/scene-graph/images'
import { layerDependencies } from '@open-pencil/scene-graph/transfer'

import { reapplyInstanceComponentProperties } from '#core/editor/components/properties'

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
  graph: SceneGraph
  pageId: string
  instanceId: string
  /** The preview's copy of each source node it holds, by the source node's ID. */
  copies: ReadonlyMap<string, string>
}

function preferredComponents(source: SceneGraph, roots: SceneNode[]): SceneNode[] {
  const keys = new Set(
    roots.flatMap((root) =>
      [root, ...source.getChildren(root.id)].flatMap((node) =>
        node.componentPropertyDefinitions.flatMap((definition) => definition.preferredValues ?? [])
      )
    )
  )
  if (keys.size === 0) return []
  return [...source.nodes.values()].filter(
    (node) =>
      node.type === 'COMPONENT' &&
      (keys.has(node.componentKey ?? '') || keys.has(node.sourceLibraryKey ?? ''))
  )
}

/** Gives `graph` the images and variables the copied layers of `source` use, under the same IDs. */
function copyPreviewResources(source: SceneGraph, graph: SceneGraph, sourceIds: Iterable<string>) {
  const layers = [...sourceIds].flatMap((id) => source.getNode(id) ?? [])
  const dependencies = layerDependencies(source, layers)
  copyImages(source.images, graph.images, dependencies.images)
  for (const id of dependencies.collections) {
    const collection = source.variableCollections.get(id)
    if (collection) graph.addCollection(structuredClone(collection))
  }
  for (const id of dependencies.variables) {
    const variable = source.variables.get(id)
    if (variable) graph.addVariable(structuredClone(variable))
  }
}

/**
 * A scratch graph holding a component's set, everything its layers use, the components its swap
 * properties prefer, and any `include`d components, such as an instance's current swap choices,
 * with one instance of it at the origin. Property changes on that instance try the component out
 * without touching `source`.
 */
export function createComponentPreview(
  source: SceneGraph,
  componentId: string,
  include: Iterable<string> = []
): ComponentPreview {
  const component = source.getNode(componentId)
  if (component?.type !== 'COMPONENT') throw new Error('Preview component not found')
  const parent = component.parentId ? source.getNode(component.parentId) : undefined
  const root = parent?.type === 'COMPONENT_SET' ? parent : component
  const roots = consumerDependencyRoots(source, root)
  const extras = [
    ...preferredComponents(source, roots),
    ...[...include].flatMap((id) => {
      const node = source.getNode(id)
      return node?.type === 'COMPONENT' ? [node] : []
    })
  ]
  for (const extra of extras)
    for (const dependency of consumerDependencyRoots(source, extra)) roots.push(dependency)

  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const mapped = copyPreviewDefinitions(source, graph, roots, page.id)
  copyPreviewResources(source, graph, mapped.keys())
  const previewComponentId = mapped.get(component.id)
  if (!previewComponentId) throw new Error('Preview definition could not be copied')
  const instance = graph.createInstance(previewComponentId, page.id, { x: 0, y: 0 })
  if (!instance) throw new Error('Preview instance could not be created')
  return { graph, pageId: page.id, instanceId: instance.id, copies: mapped }
}

/**
 * Shows another variant of its set on the preview's instance, in one step, so a variant whose
 * values differ in several properties is reached even where no variant lies between them.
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
  return true
}
