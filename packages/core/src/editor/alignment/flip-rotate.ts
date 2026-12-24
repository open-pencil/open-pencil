import { compact } from 'es-toolkit'

import type { SceneNode } from '@open-pencil/scene-graph'

import { assertNodeEditable } from '#core/editor/capabilities'
import { prepareSlotEdits } from '#core/editor/components/slots'
import { recordEdit } from '#core/editor/history/edit'
import { fitEnclosingGroupsWithUndo } from '#core/editor/structure/group/bounds'
import type { EditorContext } from '#core/editor/types'
import { isometricTurn, takesSkew, type IsometricFace } from '#core/geometry/isometric'

export function createFlipRotateActions(ctx: EditorContext) {
  function flipNodes(nodeIds: string[], axis: 'horizontal' | 'vertical') {
    if (nodeIds.length === 0) return

    recordEdit(ctx, { label: 'Flip', selection: 'keep' }, () => {
      for (const id of nodeIds) {
        const node = ctx.graph.getNode(id)
        if (!node) continue
        ctx.graph.updateNode(
          id,
          axis === 'horizontal' ? { flipX: !node.flipX } : { flipY: !node.flipY }
        )
      }
    })

    ctx.requestRender()
  }

  /** Turns layers as one undo step, then fits their auto layouts and the groups around them. */
  function turnNodes(turns: Map<string, Partial<SceneNode>>, label = 'Rotate') {
    const turned = [...turns].filter(([id]) => ctx.graph.getNode(id))
    if (turned.length === 0) {
      return
    }
    for (const [id] of turned) {
      assertNodeEditable(ctx.graph, id)
    }
    recordEdit(ctx, { label, selection: 'restore' }, () => {
      for (const [id, turn] of turned) {
        ctx.graph.updateNode(id, turn)
      }
      const parentIds = compact(turned.map(([id]) => ctx.graph.getNode(id)?.parentId))
      ctx.runLayoutForParents(parentIds)
      fitEnclosingGroupsWithUndo(ctx, parentIds)
    })
    ctx.requestRender()
  }

  function rotateNodes(nodeIds: string[], degrees: number) {
    const turns = new Map<string, Partial<SceneNode>>()
    for (const id of nodeIds) {
      const node = ctx.graph.getNode(id)
      if (node) {
        turns.set(id, { rotation: (((node.rotation + degrees) % 360) + 360) % 360 })
      }
    }
    turnNodes(turns)
  }

  /**
   * Lays layers on a face of an isometric cube, about their centers, or for null lays the skewed
   * ones flat and upright again. A layer that is only turned is flat already and keeps its turn,
   * and one inside an instance keeps its component's.
   */
  function setIsometricFace(nodeIds: string[], face: IsometricFace | null) {
    const nodes = compact(nodeIds.map((id) => ctx.graph.getNode(id))).filter(
      (node) => takesSkew(ctx.graph, node) && (face !== null || node.skew !== 0)
    )
    const turns = new Map(
      nodes.map((node) => [node.id, face ? isometricTurn(face, node) : { rotation: 0, skew: 0 }])
    )
    ctx.undo.runBatch('Isometric', () => {
      const currentId = prepareSlotEdits(ctx, compact(nodes.map((node) => node.parentId)))
      if (!currentId) return
      turnNodes(new Map([...turns].map(([id, turn]) => [currentId(id), turn])), 'Isometric')
    })
  }

  return { flipNodes, rotateNodes, setIsometricFace, turnNodes }
}
