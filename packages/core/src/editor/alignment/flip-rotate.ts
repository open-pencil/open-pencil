import { compact } from 'es-toolkit'

import type { SceneNode } from '@open-pencil/scene-graph'

import { assertNodeEditable } from '#core/editor/capabilities'
import { recordEdit } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'

type TurnPlace = Pick<SceneNode, 'rotation'> & Partial<Pick<SceneNode, 'x' | 'y'>>

export function createFlipRotateActions(ctx: EditorContext) {
  function flipNodes(nodeIds: string[], axis: 'horizontal' | 'vertical') {
    if (nodeIds.length === 0) return

    const originals = new Map<string, { flipX: boolean; flipY: boolean }>()
    for (const id of nodeIds) {
      const node = ctx.graph.getNode(id)
      if (!node) continue
      originals.set(id, { flipX: node.flipX, flipY: node.flipY })
      const changes = axis === 'horizontal' ? { flipX: !node.flipX } : { flipY: !node.flipY }
      ctx.graph.updateNode(id, changes)
    }

    const finals = new Map<string, { flipX: boolean; flipY: boolean }>()
    for (const [id] of originals) {
      const node = ctx.graph.getNode(id)
      if (node) finals.set(id, { flipX: node.flipX, flipY: node.flipY })
    }

    ctx.undo.push({
      label: 'Flip',
      forward: () => {
        for (const [id, val] of finals) ctx.graph.updateNode(id, val)
      },
      inverse: () => {
        for (const [id, val] of originals) ctx.graph.updateNode(id, val)
      }
    })

    ctx.requestRender()
  }

  function turnNodes(turns: Map<string, TurnPlace>) {
    const turned = [...turns].filter(([id]) => ctx.graph.getNode(id))
    if (turned.length === 0) {
      return
    }
    for (const [id] of turned) {
      assertNodeEditable(ctx.graph, id)
    }
    recordEdit(ctx, { label: 'Rotate', restoresSelection: true }, () => {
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
        turns.set(id, {
          rotation: (((node.rotation + degrees) % 360) + 360) % 360
        })
      }
    }
    turnNodes(turns)
  }

  return { flipNodes, rotateNodes, turnNodes }
}
