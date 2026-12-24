import { canMoveLayerInto } from '@open-pencil/scene-graph/instances'

import { assertNodeEditable } from '#core/editor/capabilities'
import { prepareSlotEdits } from '#core/editor/components/slots'
import { recordEdit } from '#core/editor/history/edit'
import { fitEnclosingGroupsWithUndo } from '#core/editor/structure/group/bounds'
import type { EditorContext } from '#core/editor/types'

export function createStructureReorderActions(ctx: EditorContext) {
  function doReorderChild(nodeId: string, parentId: string, insertIndex: number) {
    assertNodeEditable(ctx.graph, nodeId)
    assertNodeEditable(ctx.graph, parentId)
    const node = ctx.graph.getNode(nodeId)
    if (!node) return

    if (node.parentId !== parentId) {
      const absPos = ctx.graph.getAbsolutePosition(nodeId)
      const parentAbs = ctx.graph.getAbsolutePosition(parentId)
      ctx.graph.updateNode(nodeId, { x: absPos.x - parentAbs.x, y: absPos.y - parentAbs.y })
    }

    ctx.graph.insertChildAt(nodeId, parentId, insertIndex)
    ctx.runLayoutForParents([parentId])
  }

  function reorderInAutoLayout(nodeId: string, parentId: string, insertIndex: number) {
    // One undo step for the move, any slot it claims, and the group it leaves.
    ctx.undo.runBatch('Reorder', () => reorderInFlow(nodeId, parentId, insertIndex))
  }

  function reorderInFlow(nodeId: string, parentId: string, insertIndex: number) {
    const parent = ctx.graph.getNode(parentId)
    if (!parent || parent.layoutMode === 'NONE') return

    const node = ctx.graph.getNode(nodeId)
    if (!node) return
    const origParentId = node.parentId ?? ctx.state.currentPageId
    if (origParentId !== parentId && !canMoveLayerInto(ctx.graph, nodeId, parentId)) return
    const currentId = prepareSlotEdits(ctx, [origParentId, parentId])
    if (!currentId) return

    recordEdit(ctx, { label: 'Reorder', selection: 'keep' }, () =>
      doReorderChild(currentId(nodeId), currentId(parentId), insertIndex)
    )
    fitEnclosingGroupsWithUndo(ctx, [currentId(origParentId)])
  }

  /**
   * Moves a layer to `insertIndex` among `newParentId`'s children, counted without the layer. A
   * new parent keeps the layer where it is drawn, as moving it into a frame on the canvas does, and
   * is refused when it would put a component inside itself or a main component in an instance.
   */
  function reorderChildWithUndo(nodeId: string, newParentId: string, insertIndex: number) {
    // One undo step for the move, any slot it claims, and the groups it changes.
    ctx.undo.runBatch('Reorder', () => reorderChild(nodeId, newParentId, insertIndex))
  }

  function reorderChild(nodeId: string, newParentId: string, insertIndex: number) {
    assertNodeEditable(ctx.graph, nodeId)
    assertNodeEditable(ctx.graph, newParentId)
    const node = ctx.graph.getNode(nodeId)
    if (!node) return
    const origParentId = node.parentId ?? ctx.state.currentPageId
    const reparents = origParentId !== newParentId
    if (reparents && !canMoveLayerInto(ctx.graph, nodeId, newParentId)) return
    const currentId = prepareSlotEdits(ctx, [origParentId, newParentId])
    if (!currentId) return
    const movedId = currentId(nodeId)
    const targetId = currentId(newParentId)
    const parentIds = [targetId, currentId(origParentId)]
    recordEdit(ctx, { label: 'Reorder', selection: 'keep' }, () => {
      if (reparents) ctx.graph.reparentNode(movedId, targetId)
      ctx.graph.insertChildAt(movedId, targetId, insertIndex)
      // A new parent can change what the layer inherits, such as its layout direction.
      if (reparents) ctx.runLayoutForNode(movedId)
      ctx.runLayoutForParents(parentIds)
    })
    // Groups the layer left or joined fit their layers; a stacking change can move a group's box
    // too, when a mask changes what it clips.
    fitEnclosingGroupsWithUndo(ctx, parentIds)
  }

  /**
   * Puts a frame's children in `childIds`. Only the children it moves need to be editable, so a
   * read-only library layer that keeps its place does not block reordering its siblings.
   */
  function applyChildOrder(parentId: string, childIds: readonly string[]) {
    assertNodeEditable(ctx.graph, parentId)
    const current = ctx.graph.getNode(parentId)?.childIds ?? []
    const moved = childIds.filter((childId, index) => current[index] !== childId)
    for (const childId of moved) assertNodeEditable(ctx.graph, childId)
    for (const [index, childId] of childIds.entries()) {
      if (ctx.graph.getNode(parentId)?.childIds[index] === childId) continue
      ctx.graph.insertChildAt(childId, parentId, index)
    }
    ctx.runLayoutForParents([parentId])
    ctx.requestRender()
  }

  /**
   * Puts a frame's children in `order` as one undo step with any slot it claims, laying the frame
   * out once.
   */
  function setChildOrder(parentId: string, order: readonly string[], label = 'Reorder') {
    const before = ctx.graph.getNode(parentId)?.childIds
    if (!before || order.every((id, index) => id === before[index])) return
    ctx.undo.runBatch(label, () => {
      const currentId = prepareSlotEdits(ctx, [parentId])
      if (!currentId) return
      recordEdit(ctx, { label, selection: 'keep' }, () =>
        applyChildOrder(currentId(parentId), order.map(currentId))
      )
    })
  }

  function moveSelectionInZOrder(
    label: string,
    reorder: (childIds: readonly string[], selectedIds: ReadonlySet<string>) => string[]
  ) {
    const selectedIds = ctx.state.selectedIds
    for (const id of selectedIds) assertNodeEditable(ctx.graph, id)
    const parentIds = new Set<string>()
    for (const id of selectedIds) {
      const parentId = ctx.graph.getNode(id)?.parentId
      if (parentId) parentIds.add(parentId)
    }

    recordEdit(ctx, { label, selection: 'keep' }, () => {
      for (const parentId of parentIds) {
        const childIds = ctx.graph.getNode(parentId)?.childIds
        if (!childIds) continue
        const next = reorder(childIds, selectedIds)
        if (next.every((id, index) => id === childIds[index])) continue
        applyChildOrder(parentId, next)
      }
    })
  }

  function moveAdjacent(
    childIds: readonly string[],
    selectedIds: ReadonlySet<string>,
    direction: 'forward' | 'backward'
  ) {
    const result = [...childIds]
    const start = direction === 'forward' ? result.length - 2 : 1
    const end = direction === 'forward' ? -1 : result.length
    const step = direction === 'forward' ? -1 : 1
    for (let index = start; index !== end; index += step) {
      const neighborIndex = index - step
      const current = result[index]
      const neighbor = result[neighborIndex]
      if (current && neighbor && selectedIds.has(current) && !selectedIds.has(neighbor)) {
        result[index] = neighbor
        result[neighborIndex] = current
      }
    }
    return result
  }

  function bringForward() {
    moveSelectionInZOrder('Bring forward', (childIds, selectedIds) =>
      moveAdjacent(childIds, selectedIds, 'forward')
    )
  }

  function sendBackward() {
    moveSelectionInZOrder('Send backward', (childIds, selectedIds) =>
      moveAdjacent(childIds, selectedIds, 'backward')
    )
  }

  function bringToFront() {
    moveSelectionInZOrder('Bring to front', (childIds, selectedIds) => [
      ...childIds.filter((id) => !selectedIds.has(id)),
      ...childIds.filter((id) => selectedIds.has(id))
    ])
  }

  function sendToBack() {
    moveSelectionInZOrder('Send to back', (childIds, selectedIds) => [
      ...childIds.filter((id) => selectedIds.has(id)),
      ...childIds.filter((id) => !selectedIds.has(id))
    ])
  }

  return {
    reorderInAutoLayout,
    setChildOrder,
    reorderChildWithUndo,
    bringForward,
    sendBackward,
    bringToFront,
    sendToBack
  }
}
