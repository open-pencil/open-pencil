// What enclosing instances assign the component properties that drive a copy's layers.
import { omit } from 'es-toolkit/object'

import type { SceneGraph } from '../graph'
import type { ComponentPropertyReferenceField, SceneNode } from '../types'
import { variableText } from '../variables/text'
import { assignmentOverrideField } from './overrides'

/** SLOT_CONTENT is absent because it drives children, which `ownsSlotContent` keeps instead. */
const PROPERTY_REFERENCE_FIELDS: Partial<Record<ComponentPropertyReferenceField, string>> = {
  VISIBLE: 'visible',
  TEXT: 'text',
  INSTANCE_SWAP: 'componentId'
}

/** Instance links are expected to be shallow; the cap only stops a cycle from hanging sync. */
const INSTANCE_CHAIN_LIMIT = 16

/**
 * Whether this instance's component, or the set it is a variant of, is where `propertyId` is
 * defined. Only a set counts: a component nested in an ordinary component defines its own
 * properties, not the outer one's.
 */
function definesProperty(graph: SceneGraph, instance: SceneNode, propertyId: string): boolean {
  // An instance of an instance links through to the component, so follow the chain to it.
  let component = instance.componentId ? graph.nodes.get(instance.componentId) : undefined
  for (let hops = 0; component?.type === 'INSTANCE' && hops < INSTANCE_CHAIN_LIMIT; hops++) {
    component = component.componentId ? graph.nodes.get(component.componentId) : undefined
  }
  const parent = component?.parentId ? graph.nodes.get(component.parentId) : undefined
  const set = parent?.type === 'COMPONENT_SET' ? parent : undefined
  return [component, set]
    .flatMap((node) => node?.componentPropertyDefinitions ?? [])
    .some((definition) => definition.id === propertyId)
}

interface Assignment {
  /** The instance whose assignment it is. */
  instance: SceneNode
  propertyId: string
  value: string
}

/**
 * What the nearest enclosing instance assigns `propertyId`, if any does. An instance assigns its
 * children, not itself, so the walk starts at the parent. A property id belongs to the component
 * that defines it, so the walk stops at an instance of that component even when it assigns
 * nothing; otherwise an outer instance's unrelated property of the same id wins.
 */
function findEnclosingAssignment(
  graph: SceneGraph,
  node: SceneNode,
  propertyId: string
): Assignment | undefined {
  let current = node.parentId ? graph.nodes.get(node.parentId) : undefined
  while (current) {
    if (current.type === 'INSTANCE') {
      if (Object.hasOwn(current.componentPropertyAssignments, propertyId))
        return {
          instance: current,
          propertyId,
          value: current.componentPropertyAssignments[propertyId]
        }
      if (definesProperty(graph, current, propertyId)) return undefined
    }
    current = current.parentId ? graph.nodes.get(current.parentId) : undefined
  }
  return undefined
}

/** Resolve an assignment in the text layer's modes, not the component's or instance's. */
export function assignedText(
  graph: SceneGraph,
  layer: SceneNode,
  { instance, propertyId, value }: Assignment,
  source = layer.componentId ? graph.getNode(layer.componentId) : undefined,
  bindings = layer.boundVariables
): Partial<SceneNode> {
  if (!Object.hasOwn(instance.componentPropertyTextAliases, propertyId)) {
    // A literal on a nested copy supersedes an alias inherited from its template. A
    // separate binding on the layer is not the property's to remove.
    const inherited = bindings.text && source && findEnclosingAssignment(graph, source, propertyId)
    if (
      inherited &&
      inherited.instance.componentPropertyTextAliases[propertyId]?.variableId === bindings.text
    )
      return { text: value, boundVariables: omit(bindings, ['text']) }
    return { text: value }
  }
  const alias = instance.componentPropertyTextAliases[propertyId]
  const fallback = alias.fallback ? value : (source?.text ?? layer.text)
  if (!alias.variableId) return { text: fallback }
  return {
    boundVariables: { ...bindings, text: alias.variableId },
    text: variableText(graph.resolveVariableForNode(layer.id, alias.variableId)) ?? fallback
  }
}

/** The instances around `node`, nearest first. */
function enclosingInstances(graph: SceneGraph, node: SceneNode): SceneNode[] {
  const instances: SceneNode[] = []
  if (node.parentId)
    graph.closest(node.parentId, (ancestor) => {
      if (ancestor.type === 'INSTANCE') instances.push(ancestor)
      return false
    })
  return instances
}

/** The outermost of `instances` that records `field` as an edit of `node`, or -1. */
function outermostEdit(instances: SceneNode[], node: SceneNode, field: string): number {
  return instances.findLastIndex((instance) =>
    instance.instanceOverrides.descendants.get(node.id)?.has(field)
  )
}

/**
 * Whether a text edit of `layer` outranks the assignment that drives it. As in Figma, the edit
 * made in the outer instance wins, and at the same level the assignment does. An assignment is
 * made where an override of it is recorded, or else by the instance that holds it.
 */
function textEditOutranks(graph: SceneGraph, layer: SceneNode, assignment: Assignment): boolean {
  const instances = enclosingInstances(graph, layer)
  const textLevel = outermostEdit(instances, layer, 'text')
  if (textLevel < 0) return false
  const overridden = outermostEdit(
    instances,
    assignment.instance,
    assignmentOverrideField(assignment.propertyId)
  )
  const assignmentLevel = overridden < 0 ? instances.indexOf(assignment.instance) : overridden
  return textLevel > assignmentLevel
}

/**
 * A component can gain a property-driven layer after an instance of it exists. Pass 4 leaves a
 * driven field alone, so the fresh clone has to take the enclosing instance's assignment here or
 * it keeps the component's default while every other instance layer shows the assigned value.
 */
export function applyEnclosingAssignments(graph: SceneGraph, clone: SceneNode): void {
  for (const reference of clone.componentPropertyReferences) {
    const field = PROPERTY_REFERENCE_FIELDS[reference.field]
    if (!field) continue
    const assignment = findEnclosingAssignment(graph, clone, reference.propertyId)
    if (!assignment) continue
    const { value } = assignment
    if (field === 'visible') graph.updateNode(clone.id, { visible: value === 'true' })
    else if (field === 'text') graph.updateNode(clone.id, assignedText(graph, clone, assignment))
    else if (field === 'componentId' && clone.type === 'INSTANCE' && graph.nodes.has(value)) {
      graph.swapInstanceComponent(clone.id, value)
    }
  }
  for (const child of graph.getChildren(clone.id)) applyEnclosingAssignments(graph, child)
}

/**
 * Fields a component property drives on this child. The component states the default, but
 * an enclosing instance's assignment decides the value, so synchronising must not copy the
 * default over it — a page loaded later would otherwise reset the instance to the default.
 */
export function propertyDrivenFields(
  graph: SceneGraph,
  instChild: SceneNode,
  compChild: SceneNode
): Set<string> {
  const driven = new Set<string>()
  for (const reference of compChild.componentPropertyReferences) {
    const field = PROPERTY_REFERENCE_FIELDS[reference.field]
    if (field && findEnclosingAssignment(graph, instChild, reference.propertyId)) driven.add(field)
  }
  return driven
}

/**
 * The text and visibility enclosing assignments give an existing child whose layer a property
 * drives. A layer linked to a property after the instance was made would otherwise keep what it
 * showed before, since synchronising leaves driven fields alone.
 */
export function applyAssignedFields(
  graph: SceneGraph,
  instChild: SceneNode,
  compChild: SceneNode,
  values: Partial<SceneNode>
): void {
  for (const reference of compChild.componentPropertyReferences) {
    const assignment = findEnclosingAssignment(graph, instChild, reference.propertyId)
    if (!assignment) continue
    if (reference.field === 'TEXT' && instChild.type === 'TEXT') {
      if (textEditOutranks(graph, instChild, assignment)) continue
      const text = assignedText(graph, instChild, assignment, compChild, values.boundVariables)
      Object.assign(values, text)
    } else if (reference.field === 'VISIBLE') values.visible = assignment.value === 'true'
  }
}
