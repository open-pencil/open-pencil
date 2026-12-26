import { randomHex } from '@open-pencil/std/random'

import type { SceneGraph } from '../graph'
import { overrideTarget } from '../instances/addressing'
import { instanceMainComponent } from '../instances/main-component'
import { assignmentOverrideField, setInstanceOverride } from '../instances/overrides'
import { walkInstanceSources } from '../instances/source-walk'
import type {
  ComponentPropertyDefinition,
  ComponentPropertyReferenceField,
  SceneNode
} from '../types'

export interface ComponentPropertyTarget {
  node: SceneNode
  field: ComponentPropertyReferenceField
  source: SceneNode
}

/**
 * The component that defines a main component's properties: its set when it is a variant,
 * since variants own no properties of their own (desktop 126), else the component itself.
 */
export function propertyOwner(graph: SceneGraph, component: SceneNode): SceneNode {
  const parent = component.parentId ? graph.getNode(component.parentId) : undefined
  return component.type === 'COMPONENT' && parent?.type === 'COMPONENT_SET' ? parent : component
}

export function componentPropertyOwners(graph: SceneGraph, instance: SceneNode): SceneNode[] {
  if (instance.type !== 'INSTANCE') return []
  const component = instanceMainComponent(graph, instance)
  if (!component) return []
  const parent = component.parentId ? graph.getNode(component.parentId) : null
  return parent?.type === 'COMPONENT_SET' ? [parent, component] : [component]
}

export function componentPropertyDefinitions(
  graph: SceneGraph,
  instance: SceneNode
): ComponentPropertyDefinition[] {
  const definitions = new Map<string, ComponentPropertyDefinition>()
  for (const owner of componentPropertyOwners(graph, instance)) {
    for (const definition of owner.componentPropertyDefinitions) {
      if (!definitions.has(definition.id)) definitions.set(definition.id, definition)
    }
  }
  return [...definitions.values()]
}

export function resolveComponentPropertyValue(graph: SceneGraph, value: string): SceneNode | null {
  const direct = graph.getNode(value)
  if (direct?.type === 'COMPONENT') return direct
  if (direct?.type === 'COMPONENT_SET') {
    const componentId = direct.childIds.find((id) => graph.getNode(id)?.type === 'COMPONENT')
    return componentId ? (graph.getNode(componentId) ?? null) : null
  }
  for (const node of graph.getAllNodes()) {
    if (
      node.type === 'COMPONENT' &&
      (node.componentKey === value || node.sourceLibraryKey === value || node.source.id === value)
    ) {
      return node
    }
  }
  return null
}

export function findComponentPropertyTarget(
  graph: SceneGraph,
  instance: SceneNode,
  propertyId: string
): ComponentPropertyTarget | null {
  return findComponentPropertyTargets(graph, instance, propertyId)[0] ?? null
}

export function findComponentPropertyTargets(
  graph: SceneGraph,
  instance: SceneNode,
  propertyId: string
): ComponentPropertyTarget[] {
  const targets: ComponentPropertyTarget[] = []
  walkInstanceSources(graph, instance, (source, target) => {
    const reference = source.componentPropertyReferences.find(
      (candidate) => candidate.propertyId === propertyId
    )
    if (reference) targets.push({ node: target, field: reference.field, source })
    return true
  })
  return targets
}

/**
 * Records a value a property gives a layer inside an instance as an override of the instance
 * that holds the layer's overrides.
 */
function overrideLayerField(graph: SceneGraph, node: SceneNode, field: string, value: unknown) {
  const target = overrideTarget(graph, node)
  if (!target || target.path.length === 0) return
  const { owner, path } = target
  graph.willChangeNode(owner)
  setInstanceOverride(owner.instanceOverrides, path, field, value)
  graph.updateNode(owner.id, { instanceOverrides: owner.instanceOverrides })
}

function applyTextProperty(graph: SceneGraph, targets: ComponentPropertyTarget[], value: string) {
  for (const item of targets) {
    if (item.field !== 'TEXT' || item.node.type !== 'TEXT') continue
    graph.updateNode(item.node.id, { text: value })
    overrideLayerField(graph, item.node, 'text', value)
  }
}

function applyBooleanProperty(
  graph: SceneGraph,
  targets: ComponentPropertyTarget[],
  value: string
): void {
  for (const item of targets) {
    if (item.field !== 'VISIBLE') continue
    graph.updateNode(item.node.id, { visible: value === 'true' })
    overrideLayerField(graph, item.node, 'visible', value === 'true')
  }
}

function applyInstanceSwapProperty(
  graph: SceneGraph,
  targets: ComponentPropertyTarget[],
  target: SceneNode
): void {
  for (const item of targets) {
    if (item.field !== 'INSTANCE_SWAP' || item.node.type !== 'INSTANCE') continue
    // The swap records the component the copy shows on the instance that owns it.
    graph.swapInstanceComponent(item.node.id, target.id)
    overrideLayerField(graph, item.node, 'name', target.name)
  }
}

export function applyComponentPropertyValue(
  graph: SceneGraph,
  instanceId: string,
  definition: ComponentPropertyDefinition,
  value: string
): SceneNode | null {
  const instance = graph.getNode(instanceId)
  if (instance?.type !== 'INSTANCE') return null
  if (definition.type === 'VARIANT') return null
  const targets = findComponentPropertyTargets(graph, instance, definition.id)
  const target =
    definition.type === 'INSTANCE_SWAP' ? resolveComponentPropertyValue(graph, value) : null
  if (definition.type === 'INSTANCE_SWAP' && !target) return null
  if (definition.type === 'TEXT') {
    applyTextProperty(graph, targets, value)
  } else if (definition.type === 'BOOLEAN') {
    applyBooleanProperty(graph, targets, value)
  } else if (target) {
    applyInstanceSwapProperty(graph, targets, target)
  }
  graph.updateNode(instance.id, {
    componentPropertyAssignments: {
      ...instance.componentPropertyAssignments,
      [definition.id]: definition.type === 'INSTANCE_SWAP' && target ? target.id : value
    }
  })
  return definition.type === 'INSTANCE_SWAP' ? target : instance
}

export function reapplyComponentPropertyAssignments(
  graph: SceneGraph,
  instanceId: string
): ComponentPropertyDefinition[] {
  const instance = graph.getNode(instanceId)
  if (instance?.type !== 'INSTANCE') {
    return []
  }
  const definitions = new Map(
    componentPropertyDefinitions(graph, instance).map((definition) => [definition.id, definition])
  )
  const applied: ComponentPropertyDefinition[] = []
  for (const [propertyId, value] of Object.entries(instance.componentPropertyAssignments)) {
    const definition = definitions.get(propertyId)
    if (definition && definition.type !== 'VARIANT') {
      applyComponentPropertyValue(graph, instanceId, definition, value)
      applied.push(definition)
    }
  }
  return applied
}

/**
 * Records a nested instance's assignment of `propertyId` as an override of the instance that
 * holds its overrides. An outermost instance's assignments are its own values.
 */
export function recordAssignmentOverride(
  graph: SceneGraph,
  instanceId: string,
  propertyId: string
): void {
  const instance = graph.getNode(instanceId)
  if (!instance) return
  overrideLayerField(
    graph,
    instance,
    assignmentOverrideField(propertyId),
    instance.componentPropertyAssignments[propertyId]
  )
}

function componentSubtree(graph: SceneGraph, componentId: string): SceneNode[] {
  const component = graph.getNode(componentId)
  if (!component) return []
  const nodes = [component]
  const visit = (node: SceneNode): void => {
    for (const child of graph.getChildren(node.id)) {
      nodes.push(child)
      visit(child)
    }
  }
  visit(component)
  return nodes
}

function componentInstances(graph: SceneGraph, componentId: string): SceneNode[] {
  return [...graph.getAllNodes()].filter(
    (node) => node.type === 'INSTANCE' && node.componentId === componentId
  )
}

/**
 * Unbinds the layers under `rootId` from properties of a component they no longer belong to, as a
 * detached instance's layers. What the instances among them show follows their own components.
 */
export function unbindComponentProperties(
  graph: SceneGraph,
  rootId: string,
  definitions: readonly ComponentPropertyDefinition[]
): void {
  if (definitions.length === 0) {
    return
  }
  const lost = new Set(definitions.map(({ id }) => id))
  const visit = (node: SceneNode): void => {
    const kept = node.componentPropertyReferences.filter(({ propertyId }) => !lost.has(propertyId))
    if (kept.length < node.componentPropertyReferences.length) {
      graph.updateNode(node.id, { componentPropertyReferences: kept })
    }
    if (node.type === 'INSTANCE') {
      return
    }
    for (const child of graph.getChildren(node.id)) {
      visit(child)
    }
  }
  for (const layer of graph.getChildren(rootId)) {
    visit(layer)
  }
}

function removePropertyFromNode(graph: SceneGraph, node: SceneNode, propertyId: string): void {
  if (node.componentPropertyReferences.some((reference) => reference.propertyId === propertyId)) {
    graph.updateNode(node.id, {
      componentPropertyReferences: node.componentPropertyReferences.filter(
        (reference) => reference.propertyId !== propertyId
      )
    })
  }
  if (node.type === 'INSTANCE' && propertyId in node.componentPropertyAssignments) {
    graph.updateNode(node.id, {
      componentPropertyAssignments: Object.fromEntries(
        Object.entries(node.componentPropertyAssignments).filter(([id]) => id !== propertyId)
      )
    })
  }
}

export function removeComponentProperty(
  graph: SceneGraph,
  ownerId: string,
  propertyId: string
): boolean {
  const owner = graph.getNode(ownerId)
  if (!owner || (owner.type !== 'COMPONENT' && owner.type !== 'COMPONENT_SET')) return false
  graph.updateNode(owner.id, {
    componentPropertyDefinitions: owner.componentPropertyDefinitions.filter(
      (definition) => definition.id !== propertyId
    )
  })
  const nodes = [
    ...componentSubtree(graph, owner.id),
    ...componentInstances(graph, owner.id),
    ...(owner.type === 'COMPONENT_SET'
      ? owner.childIds.flatMap((id) => [
          ...componentSubtree(graph, id),
          ...componentInstances(graph, id)
        ])
      : [])
  ]
  for (const node of nodes) removePropertyFromNode(graph, node, propertyId)
  return true
}

/**
 * Moves the boolean, text, instance swap, and slot properties a set's variants define themselves
 * onto the set, under their IDs, so the layers and instances naming them still do: a variant's
 * properties are its set's, as Figma keeps them, and combining components moves theirs to the
 * set (desktop 126). A property the set already has under that ID is not added again. Returns
 * the IDs of the set and the variants it changed.
 */
export function moveVariantPropertiesToSet(graph: SceneGraph, setId: string): string[] {
  const set = graph.getNode(setId)
  if (set?.type !== 'COMPONENT_SET') return []
  const changed: string[] = []
  const known = new Set(set.componentPropertyDefinitions.map((definition) => definition.id))
  const moved: ComponentPropertyDefinition[] = []
  for (const variant of graph.getChildren(setId)) {
    const own = variant.componentPropertyDefinitions.filter(
      (definition) => definition.type !== 'VARIANT'
    )
    if (variant.type !== 'COMPONENT' || own.length === 0) continue
    for (const definition of own) {
      if (known.has(definition.id)) continue
      known.add(definition.id)
      moved.push(definition)
    }
    graph.updateNode(variant.id, {
      componentPropertyDefinitions: variant.componentPropertyDefinitions.filter(
        (definition) => definition.type === 'VARIANT'
      )
    })
    changed.push(variant.id)
  }
  if (moved.length === 0) return changed
  graph.updateNode(setId, {
    componentPropertyDefinitions: [...moved, ...set.componentPropertyDefinitions]
  })
  return [setId, ...changed]
}

/** A new component property ID, in the `prop:` form the editor, plugin API, and design JSX share. */
export function createComponentPropertyId(): string {
  return `prop:${randomHex(8)}`
}
