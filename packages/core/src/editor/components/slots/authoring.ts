import type { SceneNode } from '@open-pencil/scene-graph'
import {
  removeComponentProperty,
  createComponentPropertyId
} from '@open-pencil/scene-graph/components'
import {
  canCreateSlot,
  createSlotProperty,
  slotOwner,
  updateSlotProperty,
  type SlotPropertyPatch
} from '@open-pencil/scene-graph/slots'

import { recordEdit } from '#core/editor/history/edit'
import { wrapInAutoLayout } from '#core/editor/structure/auto-layout-wrap'
import type { EditorContext } from '#core/editor/types'

import { recordSubtreeEdit } from './history'

/**
 * Run a change to a component's slot definitions as one undo step. Instances follow the
 * component on sync, so only the instances in `instanceIds`, whose content the change drops, are
 * recorded whole.
 */
function recordDefinitionEdit(
  ctx: EditorContext,
  label: string,
  instanceIds: readonly string[],
  mutate: () => void
): void {
  if (instanceIds.length) {
    // Those instances drop the content now rather than at the next sync, so the step holds it.
    recordSubtreeEdit(ctx, label, instanceIds, () => {
      mutate()
      for (const id of instanceIds) ctx.graph.syncInstance(id)
    })
  } else recordEdit(ctx, { label, selection: 'keep' }, mutate)
  ctx.requestRender()
}

export function createSlotAuthoringActions(ctx: EditorContext) {
  /** Make a frame of a main component a slot. */
  function convertToSlot(frameId: string): string | null {
    const frame = ctx.graph.getNode(frameId)
    const owner = frame && canCreateSlot(ctx.graph, frame) ? slotOwner(ctx.graph, frame) : undefined
    if (!frame || !owner) return null
    const id = createComponentPropertyId()
    recordDefinitionEdit(ctx, 'Create slot', [], () => {
      createSlotProperty(ctx.graph, frame.id, id)
    })
    return id
  }

  /**
   * Turn the selection into a slot, as Figma's Create slot does: a selected frame of a main
   * component becomes one; other layers are first wrapped in a new auto layout frame.
   */
  function createSlot(nodes: SceneNode[]): string | null {
    const first = nodes.at(0)
    if (!first) return null
    if (nodes.length === 1 && canCreateSlot(ctx.graph, first)) return convertToSlot(first.id)
    if (!slotOwner(ctx.graph, first)) return null
    return ctx.undo.runBatch('Create slot', () => {
      const frameId = wrapInAutoLayout(ctx, nodes)
      if (!frameId) return null
      ctx.graph.updateNode(frameId, { name: 'Slot' })
      return convertToSlot(frameId)
    })
  }

  /** Change a slot property's name, description, preferred components, or limits. */
  function updateSlot(ownerId: string, propertyId: string, patch: SlotPropertyPatch): void {
    recordDefinitionEdit(ctx, 'Edit slot', [], () => {
      updateSlotProperty(ctx.graph, ownerId, propertyId, patch)
    })
  }

  /**
   * Remove a slot property; its frames become ordinary frames again and instances go back to
   * the component's content.
   */
  function removeSlot(ownerId: string, propertyId: string): void {
    const owner = ctx.graph.getNode(ownerId)
    if (!owner) return
    // A set's slots are its variants': their instances hold the content.
    const components = new Set([owner.id, ...owner.childIds])
    const owning = [...ctx.graph.getAllNodes()]
      .filter(
        (node) =>
          node.type === 'INSTANCE' &&
          !!node.componentId &&
          components.has(node.componentId) &&
          Object.hasOwn(node.componentPropertyAssignments, propertyId)
      )
      .map((instance) => instance.id)
    recordDefinitionEdit(ctx, 'Remove slot', owning, () => {
      removeComponentProperty(ctx.graph, owner.id, propertyId)
    })
  }

  return { createSlot, convertToSlot, updateSlot, removeSlot }
}
