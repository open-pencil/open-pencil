import { isGeneratedFrame } from '../generated'
import type { SceneGraph } from '../graph'
import { getInstanceOverride, setInstanceOverride } from '../instances/overrides'
import { cloneChildrenWithMapping } from '../instances/sync'
import type { SceneNode } from '../types'
import { applyBoundPaintColorsIn } from '../variables/paints'
import { ownsSlotContent, slotPropertyId } from './frames'

/**
 * Where layers may be added, moved, or removed under a parent:
 * - `free`: outside any instance, or inside a component definition;
 * - `slot`: inside a slot of an instance, whose content the instance owns or can claim;
 * - `locked`: anywhere else inside an instance, whose layers come from its component, or inside a
 *   generated frame such as a sticky note, whose layers come from its template.
 */
export type SlotScope =
  | { kind: 'free' }
  | { kind: 'slot'; frame: SceneNode; instance: SceneNode; propertyId: string }
  | { kind: 'locked'; owner: SceneNode }

function parentOf(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  return node.parentId ? graph.nodes.get(node.parentId) : undefined
}

function nearestInstance(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  let current = parentOf(graph, node)
  while (current && current.type !== 'INSTANCE') current = parentOf(graph, current)
  return current
}

export function slotScope(graph: SceneGraph, parentId: string): SlotScope {
  let current = graph.nodes.get(parentId)
  while (current) {
    const propertyId = slotPropertyId(current)
    if (propertyId) {
      const instance = nearestInstance(graph, current)
      return instance ? { kind: 'slot', frame: current, instance, propertyId } : { kind: 'free' }
    }
    if (current.type === 'INSTANCE' || isGeneratedFrame(current))
      return { kind: 'locked', owner: current }
    current = parentOf(graph, current)
  }
  return { kind: 'free' }
}

/**
 * Whether a layer's size may be set directly: by a handle, the W and H fields, the Scale tool, a
 * script's `resize()` or `rescale()`, or a tool. A layer an instance takes from its component, a
 * nested instance included, has no size of its own, as in Figma, and neither has a layer of a
 * generated frame. Slot content is the instance's own, the component's default content too, and
 * so is a nested instance placed in a slot; `prepareSizeEdit` claims a default slot first.
 */
export function takesOwnSize(graph: SceneGraph, node: SceneNode): boolean {
  return !node.parentId || slotScope(graph, node.parentId).kind !== 'locked'
}

/**
 * Readies an edit of a layer's size; false where the layer has none of its own (`takesOwnSize`).
 * Resizing the component's default content of a slot makes the slot the instance's, as Figma does
 * on the first resize, so the content stops following the component. The editor records the same
 * claim as an undo step through `prepareSizeEdit` on the editor.
 */
export function prepareSizeEdit(graph: SceneGraph, node: SceneNode): boolean {
  if (!node.parentId) return true
  const scope = slotScope(graph, node.parentId)
  if (scope.kind === 'locked') return false
  if (scope.kind === 'slot') claimSlotContent(graph, scope)
  return true
}

/** Every layer below `node`; `enterInstances` also walks the layers of nested instances. */
function descendants(graph: SceneGraph, node: SceneNode, enterInstances: boolean): SceneNode[] {
  const result: SceneNode[] = []
  const visit = (parent: SceneNode): void => {
    for (const childId of parent.childIds) {
      const child = graph.nodes.get(childId)
      if (!child) continue
      result.push(child)
      if (enterInstances || child.type !== 'INSTANCE') visit(child)
    }
  }
  visit(node)
  return result
}

/**
 * Make the instance own its slot's content, as Figma does on the first edit: the layers
 * stay where they are, but stop following the component. Overrides the instance held for
 * them become their own values, or move to the nested instance they belong to.
 */
export function claimSlotContent(
  graph: SceneGraph,
  scope: Extract<SlotScope, { kind: 'slot' }>
): void {
  const { frame, instance, propertyId } = scope
  if (ownsSlotContent(graph, frame, propertyId)) return
  graph.willChangeNode(instance)
  const overrides = instance.instanceOverrides
  for (const node of descendants(graph, frame, false)) {
    overrides.descendants.delete(node.id)
    if (node.type !== 'INSTANCE') {
      graph.updateNode(node.id, { componentId: null })
      continue
    }
    // A nested instance keeps the overrides its former owner applied inside it.
    graph.willChangeNode(node)
    for (const inner of descendants(graph, node, true)) {
      const fields = overrides.descendants.get(inner.id)
      if (!fields) continue
      for (const [field, value] of fields)
        if (field !== 'sourceComponentId')
          setInstanceOverride(node.instanceOverrides, node.id, inner.id, field, value)
      overrides.descendants.delete(inner.id)
    }
    graph.updateNode(node.id, { instanceOverrides: node.instanceOverrides })
  }
  graph.updateNode(instance.id, {
    instanceOverrides: overrides,
    componentPropertyAssignments: { ...instance.componentPropertyAssignments, [propertyId]: '' }
  })
}

/** The component layer an instance layer was cloned from. */
function componentSource(instance: SceneNode, node: SceneNode): string | null {
  const mapped = getInstanceOverride(
    instance.instanceOverrides,
    instance.id,
    node.id,
    'sourceComponentId'
  )
  return typeof mapped === 'string' ? mapped : node.componentId
}

/** Return the slot to its component's content: the instance stops owning it. */
export function resetSlotContent(
  graph: SceneGraph,
  scope: Extract<SlotScope, { kind: 'slot' }>
): void {
  const { frame, instance, propertyId } = scope
  for (const childId of Array.from(frame.childIds)) graph.deleteNode(childId)
  const assignments = { ...instance.componentPropertyAssignments }
  Reflect.deleteProperty(assignments, propertyId)
  graph.updateNode(instance.id, { componentPropertyAssignments: assignments })
  const source = componentSource(instance, frame)
  if (!source || !graph.nodes.has(source)) return
  cloneChildrenWithMapping(graph, source, frame.id)
  for (const childId of frame.childIds) applyBoundPaintColorsIn(graph, childId)
}

/** Remove everything from the slot; the instance keeps owning it, now empty. */
export function clearSlotContent(
  graph: SceneGraph,
  scope: Extract<SlotScope, { kind: 'slot' }>
): void {
  claimSlotContent(graph, scope)
  for (const childId of Array.from(scope.frame.childIds)) graph.deleteNode(childId)
}
