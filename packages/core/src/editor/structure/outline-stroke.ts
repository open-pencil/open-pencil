import type { SceneNode } from '@open-pencil/scene-graph'
import { deleteKeepingUsedMainComponents } from '@open-pencil/scene-graph/instances'

import {
  layersToOutline,
  outlineStrokeLayer,
  type OutlinePiece,
  type OutlinedLayer
} from '#core/canvas/outline-stroke'
import { recordEdit } from '#core/editor/history/edit'
import { fitEnclosingGroupsWithUndo } from '#core/editor/structure/group/bounds'
import type { EditorContext } from '#core/editor/types'

/** A layer to outline, where it sits, and what it becomes. */
interface Outlining {
  node: SceneNode
  parentId: string
  outlined: OutlinedLayer
}

/** Creates a piece in `parentId` at `index`, with a group's glyph vectors inside it. */
function createPiece(ctx: EditorContext, piece: OutlinePiece, parentId: string, index: number) {
  const node = ctx.graph.createNode(piece.type, parentId, piece.props)
  for (const child of piece.children) ctx.graph.createNode('VECTOR', node.id, child)
  ctx.graph.insertChildAt(node.id, parentId, index)
  return node.id
}

/**
 * Figma's Outline stroke: every stroked layer is replaced, where it was, by its fill as a shape
 * of its own under its stroke as one, both selected. Undo puts the layers back.
 */
export function outlineStrokeSelected(
  ctx: EditorContext,
  selectedNodes: SceneNode[]
): string[] | null {
  const renderer = ctx.getRenderer()
  if (!renderer) return null
  const plan: Outlining[] = []
  for (const node of layersToOutline(selectedNodes, ctx.graph)) {
    const parent = node.parentId ? ctx.graph.getNode(node.parentId) : undefined
    const outlined = parent ? outlineStrokeLayer(renderer, node, ctx.graph) : null
    if (!parent || !outlined) continue
    plan.push({
      node,
      parentId: parent.id,
      outlined
    })
  }
  if (plan.length === 0) return null

  const parentIds = new Set(plan.map((entry) => entry.parentId))
  // Groups around the outlines fit them, which can reach past the layers they replace, in the
  // same undo step.
  return ctx.undo.runBatch('Outline stroke', () => {
    const madeIds = recordEdit(ctx, { label: 'Outline stroke', selection: 'restore' }, () => {
      const made: string[] = []
      for (const { node, parentId, outlined } of plan) {
        const index = ctx.graph.getNode(parentId)?.childIds.indexOf(node.id) ?? 0
        const fill = outlined.fill ? createPiece(ctx, outlined.fill, parentId, index) : null
        const stroke = outlined.stroke
          ? createPiece(ctx, outlined.stroke, parentId, index + (fill ? 1 : 0))
          : null
        if (fill) made.push(fill)
        if (stroke) made.push(stroke)
      }
      deleteKeepingUsedMainComponents(
        ctx.graph,
        plan.map((entry) => entry.node.id)
      )
      ctx.runLayoutForParents(parentIds)
      ctx.setSelectedIds(new Set(made))
      return made
    })
    fitEnclosingGroupsWithUndo(ctx, parentIds)
    return madeIds
  })
}
