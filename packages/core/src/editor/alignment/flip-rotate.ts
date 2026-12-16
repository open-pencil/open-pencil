import { compact } from 'es-toolkit'

import type { SceneNode } from '@open-pencil/scene-graph'

import { assertNodeEditable } from '#core/editor/capabilities'
import { recordEdit } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'
import { ISOMETRIC_FACES, type IsometricFace } from '#core/geometry/isometric'

type TurnPlace = Pick<SceneNode, 'rotation'> & Partial<Pick<SceneNode, 'x' | 'y' | 'skew'>>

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

  function turnNodes(turns: Map<string, TurnPlace>, label = 'Rotate') {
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
      const parentIds = turned.map(([id]) => ctx.graph.getNode(id)?.parentId)
      ctx.runLayoutForParents(compact(parentIds))
    })
    ctx.requestRender()
  }

  function rotateNodes(nodeIds: string[], degrees: number) {
    const turns = new Map<string, TurnPlace>()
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
   * ones flat and upright again. A layer that is only turned is flat already and keeps its turn.
   */
  function setIsometricFace(nodeIds: string[], face: IsometricFace | null) {
    const turn = face ? ISOMETRIC_FACES[face] : { rotation: 0, skew: 0 }
    const ids = face ? nodeIds : nodeIds.filter((id) => ctx.graph.getNode(id)?.skew)
    turnNodes(new Map(ids.map((id) => [id, turn])), 'Isometric')
  }

  return { flipNodes, rotateNodes, setIsometricFace, turnNodes }
}
