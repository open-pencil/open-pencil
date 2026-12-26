import { trackRenames, type CurrentId } from '@open-pencil/scene-graph/instances'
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

/** Claims a slot as its own undo step. Layers selected in it stay selected under their new ids. */
function claimSlot(ctx: EditorContext, scope: InstanceSlot): void {
  const selected = [...ctx.state.selectedIds]
  const holdsSelection = selected.some((id) => ctx.graph.isDescendant(id, scope.frame.id))
  recordSubtreeEdit(
    ctx,
    'Edit slot',
    scope.instance.id,
    () => {
      const { currentId } = trackRenames(ctx.graph, () => claimSlotContent(ctx.graph, scope))
      if (selected.some((id) => currentId(id) !== id)) {
        ctx.setSelectedIds(new Set(selected.map(currentId)))
      }
    },
    holdsSelection ? 'restore' : 'keep'
  )
}

/**
 * Check every parent a structural edit touches. Returns null when one is a locked part of
 * an instance; otherwise claims each untouched slot first, so the edit lands in content the
 * instance owns. A claim can rename layers, so read every id held across this call through the
 * function it returns. Call it before mutating, inside the edit's undo batch.
 */
export function prepareSlotEdits(
  ctx: EditorContext,
  parentIds: Iterable<string>
): CurrentId | null {
  const slots = new Map<string, InstanceSlot>()
  for (const parentId of parentIds) {
    const scope = slotScope(ctx.graph, parentId)
    if (scope.kind === 'locked') return null
    if (scope.kind === 'slot') slots.set(scope.frame.id, scope)
  }
  const { currentId } = trackRenames(ctx.graph, () => {
    for (const scope of slots.values()) {
      if (!ownsSlotContent(ctx.graph, scope.frame, scope.propertyId)) claimSlot(ctx, scope)
    }
  })
  return currentId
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

  return { resetSlot, clearSlot, addInstanceToSlot }
}
