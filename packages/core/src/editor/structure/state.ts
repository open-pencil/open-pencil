import { overrideTarget, recordInstanceOverride } from '@open-pencil/scene-graph/instances'

import { assertNodeEditable } from '#core/editor/capabilities'
import {
  applyBoundVisibilityEdit,
  bindsVisibility
} from '#core/editor/components/authoring/visibility-edit'
import { recordEdit } from '#core/editor/history/edit'
import { refitGroupsAroundLayers } from '#core/editor/structure/group/bounds'
import type { EditorContext } from '#core/editor/types'
import { showInGrid } from '#core/layout/grid/edit'

export function createStructureStateActions(ctx: EditorContext) {
  /** Shows or hides a layer; one a boolean property drives sets the property, as in Figma. */
  function applyNodeVisibility(id: string, visible: boolean) {
    const node = ctx.graph.getNode(id)
    if (!node) return
    // An instance, or a copy inside one, records the change on its outermost instance.
    const owner = overrideTarget(ctx.graph, node)?.owner
    // The property takes the value even where the layer already shows it, so the two agree.
    if (owner && bindsVisibility(node) && applyBoundVisibilityEdit(ctx, id, visible)) return
    if (node.visible === visible) return
    recordEdit(ctx, { label: visible ? 'Show layer' : 'Hide layer', selection: 'keep' }, () => {
      const shown = visible ? showInGrid(ctx.graph, id) : null
      ctx.graph.updateNode(id, { visible })
      if (shown) {
        for (const [child, gridPosition] of shown.edit.cells)
          ctx.graph.updateNode(child, { gridPosition })
        ctx.graph.updateNode(shown.frame.id, shown.edit.frame)
      }
      // An override records the value the layer shows after the change.
      recordInstanceOverride(ctx.graph, id, ['visible'])
      const parentId = ctx.graph.getNode(id)?.parentId
      if (!parentId) return
      ctx.runLayoutForParents([parentId])
      refitGroupsAroundLayers(ctx, [id])
    })
  }

  function setNodeVisibility(id: string, visible: boolean) {
    assertNodeEditable(ctx.graph, id)
    applyNodeVisibility(id, visible)
  }

  function toggleNodeVisibility(id: string) {
    assertNodeEditable(ctx.graph, id)
    const node = ctx.graph.getNode(id)
    if (node) applyNodeVisibility(id, !node.visible)
  }

  function toggleNodeLock(id: string) {
    assertNodeEditable(ctx.graph, id)
    const node = ctx.graph.getNode(id)
    if (!node) return
    const locked = !node.locked
    recordEdit(ctx, { label: locked ? 'Lock layer' : 'Unlock layer', selection: 'keep' }, () =>
      ctx.graph.updateNode(id, { locked })
    )
  }

  function toggleVisibility() {
    for (const id of ctx.state.selectedIds) assertNodeEditable(ctx.graph, id)
    // Each layer takes the opposite of what it showed before any of them changed: layers a
    // property drives together would otherwise toggle it back and forth.
    const targets = [...ctx.state.selectedIds].flatMap((id) => {
      const node = ctx.graph.getNode(id)
      return node ? [[id, !node.visible] as const] : []
    })
    ctx.undo.runBatch('Toggle visibility', () => {
      for (const [id, visible] of targets) applyNodeVisibility(id, visible)
    })
  }

  function toggleLock() {
    for (const id of ctx.state.selectedIds) assertNodeEditable(ctx.graph, id)
    ctx.undo.runBatch('Toggle lock', () => {
      for (const id of ctx.state.selectedIds) toggleNodeLock(id)
    })
  }

  return { setNodeVisibility, toggleNodeVisibility, toggleNodeLock, toggleVisibility, toggleLock }
}
