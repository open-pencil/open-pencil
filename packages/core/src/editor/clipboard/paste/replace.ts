import { isNotNil } from 'es-toolkit/predicate'

import type { SceneNode } from '@open-pencil/scene-graph'
import { getAxisAlignedBoundsInParent } from '@open-pencil/scene-graph/coordinate'
import { keepUsedMainComponents } from '@open-pencil/scene-graph/instances'

import { getNodeEditCapability } from '#core/editor/capabilities'
import { translateOnCanvas } from '#core/editor/clipboard/placement'
import type { EditorContext } from '#core/editor/types'
import { computeAllLayouts } from '#core/layout'

export function selectedReplacementTargets(ctx: EditorContext) {
  const selected = [...ctx.state.selectedIds]
    .map((id) => ctx.graph.getNode(id))
    .filter(
      (node): node is SceneNode =>
        node != null && !node.locked && getNodeEditCapability(ctx.graph, node.id).editable
    )
  const selectedSet = new Set(selected.map((node) => node.id))
  return selected.filter((node) => !node.parentId || !selectedSet.has(node.parentId))
}

function reorderCreatedAtReplacementIndex(
  ctx: EditorContext,
  created: string[],
  deleted: ReadonlyArray<{ parentId: string; index: number }>
) {
  const insertParentId = deleted[0]?.parentId
  if (!insertParentId) return
  const insertIndex = deleted[0]?.index ?? 0
  for (let i = 0; i < created.length; i++) {
    // A paste that could not go into the target's parent, such as an instance of a component
    // the parent is inside, stays in the ancestor it went to.
    if (ctx.graph.getNode(created[i])?.parentId !== insertParentId) continue
    ctx.graph.insertChildAt(created[i], insertParentId, insertIndex + i)
  }
}

/**
 * Moves the replacement so its canvas box starts where the targets' did, as Figma does, so an
 * offset, rotated, or flipped frame keeps it in their place.
 */
function alignWithTargets(ctx: EditorContext, created: string[], targets: SceneNode[]) {
  const nodes = created.map((id) => ctx.graph.getNode(id)).filter(isNotNil)
  const from = getAxisAlignedBoundsInParent(nodes, ctx.graph.rootId, ctx.graph)
  const to = getAxisAlignedBoundsInParent(targets, ctx.graph.rootId, ctx.graph)
  translateOnCanvas(ctx.graph, created, to.x - from.x, to.y - from.y)
}

/** Puts pasted layers in the place of `targets`, which go, as Paste to replace does. */
export function replaceTargetsWithCreated(
  ctx: EditorContext,
  created: string[],
  targets: SceneNode[]
) {
  if (created.length === 0 || targets.length === 0) return false
  const deleted = targets.map((node) => {
    const parentId = node.parentId ?? ctx.state.currentPageId
    const parent = ctx.graph.getNode(parentId)
    return {
      id: node.id,
      parentId,
      index: parent?.childIds.indexOf(node.id) ?? -1
    }
  })

  alignWithTargets(ctx, created, targets)
  reorderCreatedAtReplacementIndex(ctx, created, deleted)
  const kept = keepUsedMainComponents(
    ctx.graph,
    deleted.map(({ id }) => id)
  )
  for (const { id } of deleted) if (!kept.has(id)) ctx.graph.deleteNode(id)
  computeAllLayouts(ctx.graph, ctx.state.currentPageId)
  ctx.setSelectedIds(new Set(created))
  return true
}
