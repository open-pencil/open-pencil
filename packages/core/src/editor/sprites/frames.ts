import { readSprite, spriteFrameChanges } from '@open-pencil/scene-graph/sprite'

import { recordEdit } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'

/** Showing a sprite's frames. */
export function createSpriteFrameActions(ctx: EditorContext) {
  /**
   * Shows `frame` of the sprite `spriteId` draws, as one undo step: the frame shown so far keeps
   * what its layers draw, then each layer draws its cel of `frame`. Returns whether it changed.
   */
  function showSpriteFrame(spriteId: string, frame: number): boolean {
    const spriteNode = ctx.graph.getNode(spriteId)
    const sprite = spriteNode ? readSprite(spriteNode) : undefined
    if (!sprite || frame === sprite.frame) return false
    const changes = spriteFrameChanges(ctx.graph, spriteId, frame)
    if (changes.length === 0) return false
    recordEdit(ctx, { label: 'Show frame', selection: 'keep' }, () => {
      for (const { id, changes: fields } of changes) ctx.graph.updateNode(id, fields)
    })
    ctx.requestRender()
    return true
  }

  return { showSpriteFrame }
}
