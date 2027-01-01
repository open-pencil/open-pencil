// What enclosing instances assign the component properties that drive a copy's layers.
import type { SceneGraph } from '../graph'
import type {
  ComponentPropertyReference,
  ComponentPropertyReferenceField,
  SceneNode
} from '../types'
import { hasLayerOverride, overrideTarget } from './addressing'
import { instanceMainComponent } from './main-component'
import { assignmentOverrideField, hasInstanceOverride, instanceOverridesAt } from './overrides'
import { recordedBindingChanges } from './overrides/values'
import { defaultOverOwnContent } from './own-content'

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
        return { instance: current, value: current.componentPropertyAssignments[propertyId] }
      if (definesProperty(graph, current, propertyId)) return undefined
    }
    current = current.parentId ? graph.nodes.get(current.parentId) : undefined
  }
  return undefined
}

function enclosingAssignment(
  graph: SceneGraph,
  node: SceneNode,
  propertyId: string
): string | undefined {
  return findEnclosingAssignment(graph, node, propertyId)?.value
}

function followsVariable(
  graph: SceneGraph,
  copy: SceneNode,
  layer: SceneNode,
  field: string
): boolean {
  const target = overrideTarget(graph, copy)
  const recorded =
    target &&
    recordedBindingChanges(
      instanceOverridesAt(target.owner.instanceOverrides, target.path),
      layer,
      copy.componentScale
    )
  return Object.hasOwn((recorded ?? layer).boundVariables, field)
}

function shownDefault(
  graph: SceneGraph,
  copy: SceneNode,
  layer: SceneNode,
  reference: ComponentPropertyReference
): string | undefined {
  const field = PROPERTY_REFERENCE_FIELDS[reference.field]
  const value = defaultOverOwnContent(graph, layer, reference)
  if (
    !field ||
    value === undefined ||
    hasLayerOverride(graph, copy, field) ||
    followsVariable(graph, copy, layer, field)
  ) {
    return undefined
  }
  return value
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

/**
 * Where among `instances` an edit of `field` on `node` is recorded: its owner, the outermost
 * instance, which records every edit inside it; -1 when nothing records one.
 */
function outermostEdit(
  graph: SceneGraph,
  instances: SceneNode[],
  node: SceneNode,
  field: string
): number {
  const target = overrideTarget(graph, node)
  if (!target || !hasInstanceOverride(target.owner.instanceOverrides, target.path, field)) return -1
  return instances.indexOf(target.owner)
}

/**
 * Whether a text edit of `layer` outranks the assignment that drives it. As in Figma, the edit
 * made in the outer instance wins, and at the same level the assignment does. An assignment is
 * made where an override of it is recorded, or else by the instance that holds it.
 */
function textEditOutranks(
  graph: SceneGraph,
  layer: SceneNode,
  propertyId: string,
  assignment: Assignment
): boolean {
  const instances = enclosingInstances(graph, layer)
  const textLevel = outermostEdit(graph, instances, layer, 'text')
  if (textLevel < 0) return false
  const overridden = outermostEdit(
    graph,
    instances,
    assignment.instance,
    assignmentOverrideField(propertyId)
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
  applyOwnEnclosingAssignments(graph, clone)
  for (const child of graph.getChildren(clone.id)) applyEnclosingAssignments(graph, child)
}

/** `applyEnclosingAssignments` for the clone alone, whose layers may be copies it did not make. */
export function applyOwnEnclosingAssignments(graph: SceneGraph, clone: SceneNode): void {
  for (const reference of clone.componentPropertyReferences) {
    const field = PROPERTY_REFERENCE_FIELDS[reference.field]
    if (!field) continue
    const value = enclosingAssignment(graph, clone, reference.propertyId)
    if (value === undefined) continue
    if (field === 'visible') graph.updateNode(clone.id, { visible: value === 'true' })
    else if (field === 'text') graph.updateNode(clone.id, { text: value })
    else if (
      field === 'componentId' &&
      clone.type === 'INSTANCE' &&
      graph.nodes.has(value) &&
      instanceMainComponent(graph, clone)?.id !== value
    ) {
      graph.swapInstanceComponent(clone.id, value)
    }
  }
}

/**
 * Fields a component property drives on this child. The component states the default, but
 * an enclosing instance's assignment decides the value, so synchronising must not copy the
 * default over it — a page loaded later would otherwise reset the instance to the default.
 * Text a recorded edit outranks the assignment for is the edit's, not the property's.
 */
export function propertyDrivenFields(
  graph: SceneGraph,
  instChild: SceneNode,
  compChild: SceneNode
): Set<string> {
  const driven = new Set<string>()
  for (const reference of compChild.componentPropertyReferences) {
    const field = PROPERTY_REFERENCE_FIELDS[reference.field]
    if (!field) continue
    const assignment = findEnclosingAssignment(graph, instChild, reference.propertyId)
    if (!assignment) {
      if (shownDefault(graph, instChild, compChild, reference) !== undefined) {
        driven.add(field)
      }
      continue
    }
    if (
      reference.field === 'TEXT' &&
      textEditOutranks(graph, instChild, reference.propertyId, assignment)
    )
      continue
    driven.add(field)
  }
  return driven
}

/**
 * The text and visibility enclosing assignments, or a default over the component's own content,
 * give an existing child whose layer a property drives. A layer linked to a property after the
 * instance was made would otherwise keep what it showed before, since synchronising leaves
 * driven fields alone.
 */
export function assignedFieldValues(
  graph: SceneGraph,
  instChild: SceneNode,
  compChild: SceneNode
): Partial<SceneNode> {
  const values: Partial<SceneNode> = {}
  for (const reference of compChild.componentPropertyReferences) {
    const assignment = findEnclosingAssignment(graph, instChild, reference.propertyId)
    const value = assignment?.value ?? shownDefault(graph, instChild, compChild, reference)
    if (value === undefined) continue
    if (reference.field === 'TEXT' && instChild.type === 'TEXT') {
      if (!assignment || !textEditOutranks(graph, instChild, reference.propertyId, assignment))
        values.text = value
    } else if (reference.field === 'VISIBLE') values.visible = value === 'true'
  }
  return values
}
