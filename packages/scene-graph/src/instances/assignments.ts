// What enclosing instances assign the component properties that drive a copy's layers.
import { isEqual } from 'es-toolkit/predicate'

import {
  componentPropertyDefinitions,
  findComponentPropertyTargets,
  resolveComponentPropertyValue
} from '../components/properties'
import { applyInstanceSwapProperty } from '../components/swap'
import type { SceneGraph } from '../graph'
import type { ComponentPropertyReferenceField, SceneNode } from '../types'
import { instanceMainComponent } from './main-component'
import { assignmentOverrideField } from './overrides'

/** A variant replaces all assignments; sync follows properties of the same component.
 * Both keep explicit assignments, even equal ones. */
export function followAssignments(
  graph: SceneGraph,
  copy: SceneNode,
  layer: SceneNode,
  protectedField: (field: string) => boolean,
  operation: 'sync' | 'swap'
): void {
  const current = copy.componentPropertyAssignments
  const source = layer.componentPropertyAssignments
  if (isEqual(current, source)) return
  const assigned = (id: string) => protectedField(assignmentOverrideField(id))
  let next: Record<string, string>
  if (operation === 'swap') {
    next = { ...source }
    for (const [id, value] of Object.entries(current)) {
      if (assigned(id)) next[id] = value
    }
  } else {
    if (instanceMainComponent(graph, copy) !== instanceMainComponent(graph, layer)) return
    next = { ...current }
    for (const { id, type } of componentPropertyDefinitions(graph, layer)) {
      if ((type !== 'TEXT' && type !== 'BOOLEAN' && type !== 'INSTANCE_SWAP') || assigned(id))
        continue
      if (Object.hasOwn(source, id)) next[id] = source[id]
      else Reflect.deleteProperty(next, id)
    }
  }
  if (!isEqual(current, next)) graph.updateNode(copy.id, { componentPropertyAssignments: next })
}

/** Text and visibility follow in syncCopy. Swaps replace a subtree, so apply only changed
 * targets, once the copy is linked to the right layers. */
export function applyChangedSwaps(
  graph: SceneGraph,
  copy: SceneNode,
  before: Record<string, string>
): void {
  const after = copy.componentPropertyAssignments
  if (before === after) return
  for (const { id, type, defaultValue } of componentPropertyDefinitions(graph, copy)) {
    if (type !== 'INSTANCE_SWAP' || before[id] === after[id]) continue
    const target = resolveComponentPropertyValue(graph, after[id] ?? defaultValue)
    if (!target) continue
    // A copy may link through a template instance that already shows the resolved component.
    const changed = findComponentPropertyTargets(graph, copy, id).filter(
      ({ node }) => instanceMainComponent(graph, node)?.id !== target.id
    )
    applyInstanceSwapProperty(graph, copy, changed, target)
  }
}

/** SLOT_CONTENT is absent because it drives children, which `ownsSlotContent` keeps instead. */
const PROPERTY_REFERENCE_FIELDS: Partial<Record<ComponentPropertyReferenceField, string>> = {
  VISIBLE: 'visible',
  TEXT: 'text',
  INSTANCE_SWAP: 'componentId'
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
  if (!node.parentId) return undefined
  const instance = graph.closest(
    node.parentId,
    (ancestor) =>
      ancestor.type === 'INSTANCE' &&
      (Object.hasOwn(ancestor.componentPropertyAssignments, propertyId) ||
        componentPropertyDefinitions(graph, ancestor).some(({ id }) => id === propertyId))
  )
  if (!instance || !Object.hasOwn(instance.componentPropertyAssignments, propertyId))
    return undefined
  return { instance, value: instance.componentPropertyAssignments[propertyId] }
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
function textEditOutranks(
  graph: SceneGraph,
  layer: SceneNode,
  propertyId: string,
  assignment: Assignment
): boolean {
  const instances = enclosingInstances(graph, layer)
  const textLevel = outermostEdit(instances, layer, 'text')
  if (textLevel < 0) return false
  const overridden = outermostEdit(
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
  for (const reference of clone.componentPropertyReferences) {
    const field = PROPERTY_REFERENCE_FIELDS[reference.field]
    if (!field) continue
    const value = findEnclosingAssignment(graph, clone, reference.propertyId)?.value
    if (value === undefined) continue
    if (field === 'visible') graph.updateNode(clone.id, { visible: value === 'true' })
    else if (field === 'text') graph.updateNode(clone.id, { text: value })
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
) {
  const driven = new Set<string>()
  const values: Partial<SceneNode> = {}
  for (const reference of compChild.componentPropertyReferences) {
    const field = PROPERTY_REFERENCE_FIELDS[reference.field]
    if (!field) continue
    const assignment = findEnclosingAssignment(graph, instChild, reference.propertyId)
    if (!assignment) continue
    driven.add(field)
    if (reference.field === 'TEXT' && instChild.type === 'TEXT') {
      if (!textEditOutranks(graph, instChild, reference.propertyId, assignment))
        values.text = assignment.value
    } else if (reference.field === 'VISIBLE') values.visible = assignment.value === 'true'
  }
  return { driven, values }
}
