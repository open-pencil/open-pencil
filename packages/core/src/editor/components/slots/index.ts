import {
  claimSlotContent,
  clearSlotContent,
  ownsSlotContent,
  resetSlotContent,
  slotScope,
  type SlotScope
} from '@open-pencil/scene-graph/slots'

import { recordEdit } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'

import { recordSubtreeEdit } from './history'

type InstanceSlot = Extract<SlotScope, { kind: 'slot' }>

/**
 * Check every parent a structural edit touches. Returns false when one is a locked part of
 * an instance; otherwise claims each untouched slot first, so the edit lands in content the
 * instance owns. Call it before mutating, inside the edit's undo batch.
 */
export function prepareSlotEdits(ctx: EditorContext, parentIds: Iterable<string>): boolean {
  const slots = new Map<string, InstanceSlot>()
  for (const parentId of parentIds) {
    const scope = slotScope(ctx.graph, parentId)
    if (scope.kind === 'locked') return false
    if (scope.kind === 'slot') slots.set(scope.frame.id, scope)
  }
  for (const scope of slots.values()) {
    if (ownsSlotContent(ctx.graph, scope.frame, scope.propertyId)) continue
    recordSubtreeEdit(ctx, 'Edit slot', scope.instance.id, () => claimSlotContent(ctx.graph, scope))
  }
  return true
}

/** Whether layers may be added to or removed from this parent at all. */
export function acceptsChildren(ctx: Pick<EditorContext, 'graph'>, parentId: string): boolean {
  return slotScope(ctx.graph, parentId).kind !== 'locked'
}

/** The parent itself, or the nearest one outside the locked part of an instance or generated frame. */
export function acceptingParent(ctx: Pick<EditorContext, 'graph'>, parentId: string): string {
  let id = parentId
  for (;;) {
    const scope = slotScope(ctx.graph, id)
    if (scope.kind !== 'locked' || !scope.owner.parentId) return id
    id = scope.owner.parentId
  }
}

export function createSlotActions(ctx: EditorContext) {
  function slotAt(frameId: string): InstanceSlot | undefined {
    const scope = slotScope(ctx.graph, frameId)
    return scope.kind === 'slot' && scope.frame.id === frameId ? scope : undefined
  }

  function resetSlot(frameId: string): void {
    const scope = slotAt(frameId)
    if (!scope) return
    recordSubtreeEdit(ctx, 'Reset slot', scope.instance.id, () =>
      resetSlotContent(ctx.graph, scope)
    )
  }

  function clearSlot(frameId: string): void {
    const scope = slotAt(frameId)
    if (!scope) return
    recordSubtreeEdit(ctx, 'Delete slot contents', scope.instance.id, () =>
      clearSlotContent(ctx.graph, scope)
    )
  }

  /** Append an instance of `componentId` to the slot and select it. */
  function addInstanceToSlot(frameId: string, componentId: string): string | null {
    const scope = slotAt(frameId)
    if (!scope || ctx.graph.getNode(componentId)?.type !== 'COMPONENT') return null
    const created: { id: string | null } = { id: null }
    // Undo removes the new instance, so it must not stay selected.
    recordEdit(ctx, { label: 'Add instance', selection: 'restore' }, () => {
      recordSubtreeEdit(ctx, 'Add instance', scope.instance.id, () => {
        claimSlotContent(ctx.graph, scope)
        created.id = ctx.graph.createInstance(componentId, frameId)?.id ?? null
      })
      if (created.id) ctx.setSelectedIds(new Set([created.id]))
    })
    return created.id
  }

  /**
   * Readies an edit of these layers' sizes, as `prepareSizeEdit` in the scene graph does: false
   * when one has no size of its own (`takesOwnSize`), and otherwise each slot still showing its
   * component's content becomes the instance's first, in an undo step of its own. Handles, the W
   * and H fields, and the Scale tool call it before they change anything.
   */
  function prepareSizeEdit(ids: Iterable<string>): boolean {
    const parentIds = [...ids].flatMap((id) => ctx.graph.getNode(id)?.parentId ?? [])
    return prepareSlotEdits(ctx, parentIds)
  }

  return { resetSlot, clearSlot, addInstanceToSlot, prepareSizeEdit }
}
