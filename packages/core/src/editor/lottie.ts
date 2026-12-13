import { readLottie, withLottie } from '@open-pencil/scene-graph/lottie'

import { recordEdit } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'
import { importLottie } from '#core/io/formats/lottie/import'
import { readLottieSource } from '#core/io/formats/lottie/source'

/**
 * Lottie commands, each one undo step: put a frame's layers back as its animation's file has
 * them, or make the frame plain layers that are no longer the animation.
 */
export function createLottieActions(ctx: EditorContext) {
  /**
   * Imports the file the Lottie frame `frameId` came from again, in place of its layers and
   * tracks, giving up edits to them; the frame keeps its place and name. False when the frame is
   * not one or its file is no longer kept.
   */
  function resetLottie(frameId: string): boolean {
    const graph = ctx.graph
    const frame = graph.getNode(frameId)
    const lottie = frame && readLottie(frame)
    const bytes = lottie && graph.images.get(lottie.source)
    const source = bytes && readLottieSource(bytes)
    if (!frame?.parentId || !source) return false
    const parentId = frame.parentId
    recordEdit(ctx, { label: 'Reset animation', selection: 'keep' }, () => {
      for (const child of graph.getChildren(frameId)) graph.deleteNode(child.id)
      const { nodeId } = importLottie(graph, parentId, source.animation, {
        name: frame.name,
        x: frame.x,
        y: frame.y,
        source
      })
      // The layers move into the frame as they are, as both frames start at their own origin.
      for (const child of graph.getChildren(nodeId)) graph.reparentNode(child.id, frameId)
      const fresh = graph.getNode(nodeId)
      if (fresh)
        graph.updateNode(frameId, {
          width: fresh.width,
          height: fresh.height,
          timeline: fresh.timeline,
          keyframeTracks: fresh.keyframeTracks,
          pluginData: withLottie(frame, readLottie(fresh))
        })
      graph.deleteNode(nodeId)
    })
    ctx.requestRender()
    return true
  }

  /** Makes the Lottie frame `frameId` plain layers, which keep how they look and move. */
  function detachLottie(frameId: string): void {
    const frame = ctx.graph.getNode(frameId)
    if (!frame || !readLottie(frame)) return
    recordEdit(ctx, { label: 'Detach animation', selection: 'keep' }, () =>
      ctx.graph.updateNode(frameId, { pluginData: withLottie(frame, null) })
    )
    ctx.requestRender()
  }

  return { resetLottie, detachLottie }
}
