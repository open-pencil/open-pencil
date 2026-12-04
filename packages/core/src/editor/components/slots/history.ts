import type { SceneNode } from '@open-pencil/scene-graph'

import { followKeptOverrides, type RenameBatch } from '#core/editor/history/document-change'
import type { Side } from '#core/editor/history/records'
import { restoreSubtree, snapshotSubtree } from '#core/editor/history/subtree'
import type { EditorContext } from '#core/editor/types'

/** Put back a recorded subtree in place of the live one, at the same position. */
function replaceSubtree(
  ctx: Pick<EditorContext, 'graph'>,
  rootId: string,
  snapshot: Map<string, SceneNode>
): void {
  const root = snapshot.get(rootId)
  const parentId = root?.parentId
  if (!root || !parentId) return
  const index = ctx.graph.getNode(parentId)?.childIds.indexOf(rootId) ?? -1
  ctx.graph.deleteNode(rootId)
  restoreSubtree(ctx.graph, root, parentId, snapshot)
  if (index >= 0) ctx.graph.insertChildAt(rootId, parentId, index)
}

/**
 * Run a slot edit as one undo step that restores whole subtrees: an instance whose slot
 * content changes, or a component and its instances when a slot is created or removed. Slot
 * edits unlink and recreate layers, which per-field undo cannot express.
 */
export function recordSubtreeEdit(
  ctx: EditorContext,
  label: string,
  rootIds: string | readonly string[],
  mutate: () => void
): void {
  const roots = typeof rootIds === 'string' ? [rootIds] : rootIds
  const before = roots.map((id) => snapshotSubtree(ctx.graph, id))
  // Layers given new ids, such as a detach's copies, take what switches kept for them along.
  const renames: RenameBatch[] = []
  const stop = ctx.graph.observeNodeChanges({
    before: () => undefined,
    created: () => undefined,
    renamed: (renamed) => renames.push([...renamed])
  })
  try {
    mutate()
  } finally {
    stop()
  }
  const after = roots.map((id) => snapshotSubtree(ctx.graph, id))
  const apply = (snapshots: Map<string, SceneNode>[], side: Side) => {
    for (const [index, id] of roots.entries()) replaceSubtree(ctx, id, snapshots[index])
    followKeptOverrides(ctx.graph, renames, side)
    for (const id of roots) ctx.runLayoutForNode(id)
    ctx.requestRender()
  }
  for (const id of roots) ctx.runLayoutForNode(id)
  ctx.requestRender()
  ctx.undo.push({
    label,
    forward: () => apply(after, 'after'),
    inverse: () => apply(before, 'before')
  })
}
