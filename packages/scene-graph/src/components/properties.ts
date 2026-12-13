import { omit } from 'es-toolkit/object'

import { randomHex } from '@open-pencil/std/random'

import type { SceneGraph } from '../graph'
import { assignedText } from '../instances/assignments'
import { findInstanceAncestor, instanceMainComponent } from '../instances/main-component'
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
  walkInstanceSources(
    graph,
    instance,
    (source, target) => {
      const reference = source.componentPropertyReferences.find(
        (candidate) => candidate.propertyId === propertyId
      )
      if (reference) targets.push({ node: target, field: reference.field, source })
      return true
    },
    true
  )
  return targets
}

function applyTextProperty(
  graph: SceneGraph,
  owner: SceneNode,
  targets: ComponentPropertyTarget[],
  propertyId: string,
  value: string
): void {
  const aliases = owner.componentPropertyTextAliases
  const variableId = Object.hasOwn(aliases, propertyId) && aliases[propertyId].variableId
  for (const item of targets) {
    if (item.field !== 'TEXT' || item.node.type !== 'TEXT') continue
    // The occurrence's binding was derived from this assignment, not a layer override.
    const replacesBinding = variableId && item.node.boundVariables.text === variableId
    graph.updateNode(item.node.id, {
      text: value,
      ...(replacesBinding && { boundVariables: omit(item.node.boundVariables, ['text']) })
    })
    if (findInstanceAncestor(graph, item.node.id)) {
      setInstanceOverride(owner.instanceOverrides, owner.id, item.node.id, 'text', value)
    }
  }
}

function applyBooleanProperty(
  graph: SceneGraph,
  owner: SceneNode,
  targets: ComponentPropertyTarget[],
  value: string
): void {
  for (const item of targets) {
    if (item.field !== 'VISIBLE') continue
    const instance = findInstanceAncestor(graph, item.node.id)
    graph.updateNode(item.node.id, { visible: value === 'true' })
    if (instance) {
      setInstanceOverride(
        owner.instanceOverrides,
        owner.id,
        item.node.id,
        'visible',
        value === 'true'
      )
    }
  }
}

function applyInstanceSwapProperty(
  graph: SceneGraph,
  owner: SceneNode,
  targets: ComponentPropertyTarget[],
  target: SceneNode
): void {
  for (const item of targets) {
    if (item.field !== 'INSTANCE_SWAP' || item.node.type !== 'INSTANCE') continue
    graph.swapInstanceComponent(item.node.id, target.id)
    setInstanceOverride(owner.instanceOverrides, owner.id, item.node.id, 'name', target.name)
    setInstanceOverride(owner.instanceOverrides, owner.id, item.node.id, 'componentId', target.id)
    setInstanceOverride(
      owner.instanceOverrides,
      owner.id,
      item.node.id,
      'sourceComponentId',
      item.source.id
    )
    graph.updateNode(owner.id, { instanceOverrides: owner.instanceOverrides })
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
    applyTextProperty(graph, instance, targets, definition.id, value)
  } else if (definition.type === 'BOOLEAN') {
    applyBooleanProperty(graph, instance, targets, value)
  } else if (target) {
    applyInstanceSwapProperty(graph, instance, targets, target)
  }
  graph.updateNode(instance.id, {
    ...(Object.hasOwn(instance.componentPropertyTextAliases, definition.id) && {
      componentPropertyTextAliases: omit(instance.componentPropertyTextAliases, [definition.id])
    }),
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
    if (!definition || definition.type === 'VARIANT') continue
    if (
      definition.type === 'TEXT' &&
      Object.hasOwn(instance.componentPropertyTextAliases, propertyId)
    ) {
      // A variant switch replays the assignment; it never authors the fallback as text.
      for (const { node, field } of findComponentPropertyTargets(graph, instance, propertyId)) {
        if (field === 'TEXT' && node.type === 'TEXT')
          graph.updateNode(node.id, assignedText(graph, node, { instance, propertyId, value }))
      }
    } else applyComponentPropertyValue(graph, instanceId, definition, value)
    applied.push(definition)
  }
  return applied
}

export function recordAssignmentOverride(
  graph: SceneGraph,
  instanceId: string,
  propertyId: string
): void {
  const instance = graph.getNode(instanceId)
  const owner = instance?.parentId ? findInstanceAncestor(graph, instance.parentId) : undefined
  if (!instance || !owner) {
    return
  }
  setInstanceOverride(
    owner.instanceOverrides,
    owner.id,
    instance.id,
    assignmentOverrideField(propertyId),
    instance.componentPropertyAssignments[propertyId]
  )
  graph.updateNode(owner.id, { instanceOverrides: owner.instanceOverrides })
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
      componentPropertyAssignments: omit(node.componentPropertyAssignments, [propertyId]),
      componentPropertyTextAliases: omit(node.componentPropertyTextAliases, [propertyId])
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
