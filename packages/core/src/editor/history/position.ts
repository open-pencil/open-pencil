import type { Vector } from '@open-pencil/scene-graph/primitives'

import type { EditorContext } from '#core/editor/types'

import { recordFieldEdits } from './edit'

export function collectNodePositions(
  ctx: EditorContext,
  ids: Iterable<string>
): Map<string, Vector> {
  const positions = new Map<string, Vector>()
  for (const id of ids) {
    const node = ctx.graph.getNode(id)
    if (node) positions.set(id, { x: node.x, y: node.y })
  }
  return positions
}

/** Records layers already moved from `originals` to where they are now as one undo step. */
export function pushPositionUndo(
  ctx: EditorContext,
  label: string,
  originals: ReadonlyMap<string, Vector>
): void {
  recordFieldEdits(
    ctx,
    { label },
    // Positions only, whatever else a caller's map carries.
    [...originals].map(([id, { x, y }]) => ({ id, before: { x, y } }))
  )
}

/**
 * Lays the moved layers out, then records one undo step from `originals` to where they ended up.
 * Layers an auto layout holds in place snap back, so an edit that moves nothing records nothing.
 */
export function commitPositionChange(
  ctx: EditorContext,
  label: string,
  originals: Map<string, Vector>
): void {
  for (const id of originals.keys()) ctx.runLayoutForNode(id)
  pushPositionUndo(ctx, label, originals)
}
