import { compact } from 'es-toolkit'

import type { EditorContext } from '#core/editor/types'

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

  function setRotations(rotations: Map<string, number>) {
    for (const [id, rotation] of rotations) {
      ctx.graph.updateNode(id, { rotation })
    }
    const parentIds = [...rotations.keys()].map((id) => ctx.graph.getNode(id)?.parentId)
    ctx.runLayoutForParents(compact(parentIds))
  }

  function rotateNodes(nodeIds: string[], degrees: number) {
    if (nodeIds.length === 0) return

    const originals = new Map<string, number>()
    const finals = new Map<string, number>()
    for (const id of nodeIds) {
      const node = ctx.graph.getNode(id)
      if (!node) continue
      originals.set(id, node.rotation)
      finals.set(id, (((node.rotation + degrees) % 360) + 360) % 360)
    }
    setRotations(finals)

    ctx.undo.push({
      label: 'Rotate',
      forward: () => setRotations(finals),
      inverse: () => setRotations(originals)
    })

    ctx.requestRender()
  }

  return { flipNodes, rotateNodes }
}
