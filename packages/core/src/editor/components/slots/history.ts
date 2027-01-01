import { recordEdit } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'

/** Reports a layer and every layer under it as about to change, so an edit records each. */
function reportSubtree(ctx: EditorContext, id: string): void {
  const node = ctx.graph.getNode(id)
  if (!node) return
  ctx.graph.willChangeNode(node)
  for (const childId of node.childIds) reportSubtree(ctx, childId)
}

/**
 * Run a slot edit as one undo step of whole subtrees: an instance whose slot content changes, or
 * a component and its instances when a slot is created or removed. Slot edits unlink, recreate,
 * and rewrite layers in place, so every layer under the roots is recorded before it runs.
 */
export function recordSubtreeEdit(
  ctx: EditorContext,
  label: string,
  rootIds: string | readonly string[],
  mutate: () => void,
  selection: 'keep' | 'restore' = 'keep'
): void {
  const roots = typeof rootIds === 'string' ? [rootIds] : rootIds
  recordEdit(ctx, { label, selection }, () => {
    for (const id of roots) reportSubtree(ctx, id)
    mutate()
    for (const id of roots) ctx.runLayoutForNode(id)
  })
  ctx.requestRender()
}
