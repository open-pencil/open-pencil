import { omit } from 'es-toolkit/object'

import { appendAll } from '@open-pencil/std/arrays'

import type { SceneGraph } from '../graph'
import {
  deleteLayerOverride,
  isSwappedAt,
  overrideTarget,
  setLayerOverride
} from '../instances/addressing'
import { deleteKeepingUsedMainComponents } from '../instances/deleted'
import { isInstanceLayerId } from '../instances/layer-ids'
import { instanceMainComponent } from '../instances/main-component'
import { assignmentOverrideField, hasInstanceOverride } from '../instances/overrides'
import type { SceneNode } from '../types'

/** The slot property a frame holds the content of, if it is a slot. */
export function slotPropertyId(node: SceneNode): string | undefined {
  return node.componentPropertyReferences.find((reference) => reference.field === 'SLOT_CONTENT')
    ?.propertyId
}

/**
 * Whether this slot frame's children belong to its instance rather than its component: the
 * nearest enclosing instance assigned the slot itself, as Figma has it. A copy of a nested
 * instance carries what its component's layer assigned, which keeps following the component;
 * only an assignment its owner overrides is the copy's own. Such content is never synced from
 * the component.
 */
export function ownsSlotContent(
  graph: SceneGraph,
  node: SceneNode,
  propertyId = slotPropertyId(node)
): boolean {
  if (!propertyId || !node.parentId) return false
  const holder = graph.closest(node.parentId, (ancestor) => ancestor.type === 'INSTANCE')
  if (!holder || !Object.hasOwn(holder.componentPropertyAssignments, propertyId)) return false
  const target = overrideTarget(graph, holder)
  if (!target || target.path.length === 0) return true
  // A swapped copy shows a component of its own, whose slots its assignments fill.
  if (isSwappedAt(target.owner, target.path)) return true
  return hasInstanceOverride(
    target.owner.instanceOverrides,
    target.path,
    assignmentOverrideField(propertyId)
  )
}

/**
 * Whether `node` is content of a slot its instance owns: such layers keep the ids they had as
 * copies, as in Figma, but no longer follow the component.
 */
export function isOwnedSlotContent(graph: SceneGraph, node: SceneNode): boolean {
  if (!node.parentId) return false
  const found = graph.closest(
    node.parentId,
    (ancestor) => ancestor.type === 'INSTANCE' || ownsSlotContent(graph, ancestor)
  )
  return !!found && found.type !== 'INSTANCE'
}

/** The name of a slot property as the instance's component (or the component's set) defines it. */
function slotName(graph: SceneGraph, instance: SceneNode, propertyId: string) {
  const component = instanceMainComponent(graph, instance)
  const set = component?.parentId ? graph.nodes.get(component.parentId) : undefined
  return [component, set]
    .flatMap((node) => node?.componentPropertyDefinitions ?? [])
    .find((definition) => definition.id === propertyId && definition.type === 'SLOT')?.name
}

/** An instance's slot frames, without entering nested instances, whose slots are their own. */
export function instanceSlotFrames(graph: SceneGraph, instance: SceneNode): SceneNode[] {
  const frames: SceneNode[] = []
  const visit = (node: SceneNode): void => {
    for (const childId of node.childIds) {
      const child = graph.nodes.get(childId)
      if (!child) continue
      if (slotPropertyId(child)) frames.push(child)
      else if (child.type !== 'INSTANCE') visit(child)
    }
  }
  visit(instance)
  return frames
}

/** One slot's owned content, parked while the instance it belongs to is rebuilt. */
interface ParkedSlot {
  /** Names of the nested instances leading to the slot's owner; empty for the instance itself. */
  path: string[]
  /** The slot property's name, which the replacement must share. */
  name: string
  /** Content layer ids, in layer order. */
  content: string[]
  /** The instance whose slot held it, which a switch may rename but keeps. */
  owner: SceneNode
  propertyId: string
}

/** Owned slot content parked under an instance while its component changes. */
export interface ParkedSlotContent {
  slots: ParkedSlot[]
  /** The instance's own slot assignments the content was parked from. */
  propertyIds: string[]
}

/** Instances directly inside this one: not inside another nested instance or a slot. */
function nestedInstances(graph: SceneGraph, owner: SceneNode): SceneNode[] {
  const found: SceneNode[] = []
  const visit = (node: SceneNode): void => {
    for (const childId of node.childIds) {
      const child = graph.nodes.get(childId)
      if (!child || slotPropertyId(child)) continue
      if (child.type === 'INSTANCE') found.push(child)
      else visit(child)
    }
  }
  visit(owner)
  return found
}

/** The nested instance a name path leads to from `root`, matched by layer name as Figma does. */
function instanceAtPath(
  graph: SceneGraph,
  root: SceneNode,
  path: readonly string[]
): SceneNode | undefined {
  let current: SceneNode | undefined = root
  for (const name of path) {
    current = current && nestedInstances(graph, current).find((node) => node.name === name)
  }
  return current
}

/**
 * Park the slot content an instance and the instances nested in it own, by slot name and the
 * nested instance's name path, directly under the instance, so its component can be replaced.
 * Figma keeps that content when a variant switch or swap leads to slots of the same names.
 */
export function detachOwnedSlotContent(graph: SceneGraph, instance: SceneNode): ParkedSlotContent {
  const parked: ParkedSlotContent = { slots: [], propertyIds: [] }
  const visit = (owner: SceneNode, path: string[]): void => {
    for (const nested of nestedInstances(graph, owner)) visit(nested, [...path, nested.name])
    for (const frame of instanceSlotFrames(graph, owner)) {
      const propertyId = slotPropertyId(frame)
      // Content the component assigned is its copies, which the rebuild keeps by their ids.
      if (!propertyId || !ownsSlotContent(graph, frame, propertyId)) continue
      if (owner.id === instance.id) parked.propertyIds.push(propertyId)
      const name = slotName(graph, owner, propertyId)
      const key = [...path, name].join('\u0000')
      if (!name || parked.slots.some((slot) => [...slot.path, slot.name].join('\u0000') === key))
        continue
      const content = [...frame.childIds]
      for (const id of content) graph.insertChildAt(id, instance.id, instance.childIds.length)
      parked.slots.push({ path, name, content, owner, propertyId })
      // A nested copy may be renamed after the layer it copies next; restoring assigns it again.
      if (owner.id !== instance.id) unassignSlotContent(graph, owner, propertyId)
    }
  }
  visit(instance, [])
  return parked
}

function assignsOtherContent(owner: SceneNode, propertyId: string, slot: ParkedSlot): boolean {
  // The same layer, though the switch may have renamed it after the one it copies now.
  const parkedFromHere = owner === slot.owner && propertyId === slot.propertyId
  return !parkedFromHere && Object.hasOwn(owner.componentPropertyAssignments, propertyId)
}

/** Move parked content into the slots of the same names and paths, and reassign them. */
export function restoreOwnedSlotContent(
  graph: SceneGraph,
  instance: SceneNode,
  parked: ParkedSlotContent
): void {
  if (parked.slots.length === 0 && parked.propertyIds.length === 0) return
  graph.updateNode(instance.id, {
    componentPropertyAssignments: Object.fromEntries(
      Object.entries(instance.componentPropertyAssignments).filter(
        ([id]) => !parked.propertyIds.includes(id)
      )
    )
  })
  const unplaced: string[] = []
  for (const slot of parked.slots) {
    const owner = instanceAtPath(graph, instance, slot.path)
    const frame =
      owner &&
      instanceSlotFrames(graph, owner).find((candidate) => {
        const propertyId = slotPropertyId(candidate)
        return !!propertyId && slotName(graph, owner, propertyId) === slot.name
      })
    const propertyId = frame && slotPropertyId(frame)
    if (!owner || !frame || !propertyId || assignsOtherContent(owner, propertyId, slot)) {
      appendAll(unplaced, slot.content)
      continue
    }
    for (const id of Array.from(frame.childIds)) graph.deleteNode(id)
    for (const [index, id] of slot.content.entries()) graph.insertChildAt(id, frame.id, index)
    assignOwnSlotContent(graph, owner, propertyId)
  }
  deleteKeepingUsedMainComponents(graph, unplaced)
}

/** Stops `holder` assigning the slot `propertyId`, its owner's record of that included. */
function unassignSlotContent(graph: SceneGraph, holder: SceneNode, propertyId: string) {
  graph.updateNode(holder.id, {
    componentPropertyAssignments: omit(holder.componentPropertyAssignments, [propertyId])
  })
  const owner = deleteLayerOverride(graph, holder, assignmentOverrideField(propertyId))
  if (owner) graph.updateNode(owner.id, { instanceOverrides: owner.instanceOverrides })
}

/**
 * Makes the slot `propertyId` of `holder` hold content of its own: the instance assigns it, and
 * for a copy its owner records that assignment, which is what makes it the copy's own.
 */
export function assignOwnSlotContent(graph: SceneGraph, holder: SceneNode, propertyId: string) {
  graph.updateNode(holder.id, {
    componentPropertyAssignments: { ...holder.componentPropertyAssignments, [propertyId]: '' }
  })
  if (!isInstanceLayerId(holder.id)) return
  const owner = setLayerOverride(graph, holder, assignmentOverrideField(propertyId), '')
  if (owner) graph.updateNode(owner.id, { instanceOverrides: owner.instanceOverrides })
}
