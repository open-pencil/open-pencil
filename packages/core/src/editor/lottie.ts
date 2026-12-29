import { pick } from 'es-toolkit/object'

import { refreshInstanceOverrideValues } from '@open-pencil/scene-graph/instances'
import { readLottie, withLottie } from '@open-pencil/scene-graph/lottie'

import { recordEdit } from '#core/editor/history/edit'
import type { EditorContext } from '#core/editor/types'
import { importLottie } from '#core/io/formats/lottie/import'
import { readLottieSource } from '#core/io/formats/lottie/source'

/** What a reset puts back on the frame itself: all it draws and plays, not where it is placed. */
const RESET_FIELDS = [
  'width',
  'height',
  'opacity',
  'visible',
  'clipsContent',
  'fills',
  'strokes',
  'strokeWeight',
  'strokeCap',
  'strokeJoin',
  'dashPattern',
  'effects',
  'cornerRadius',
  'timeline',
  'keyframeTracks'
] as const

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
      // The layers move into the frame as they are, in order, whatever turns the frame: both
      // frames start at their own origin.
      for (const [index, child] of graph.getChildren(nodeId).entries())
        graph.insertChildAt(child.id, frameId, index)
      const fresh = graph.getNode(nodeId)
      if (fresh)
        graph.updateNode(frameId, {
          // How the file draws the frame comes back; where it is placed stays.
          ...pick(fresh, RESET_FIELDS),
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
    const lottie = frame && readLottie(frame)
    if (!frame || !lottie) return
    // In an instance the component's frame stays the animation, which syncing would mark the
    // copy with again; the copy keeps a mark saying it was made plain layers.
    const inInstance = frame.parentId
      ? ctx.graph.closest(frame.parentId, (node) => node.type === 'INSTANCE') !== undefined
      : false
    recordEdit(ctx, { label: 'Detach animation', selection: 'keep' }, () => {
      ctx.graph.updateNode(frameId, {
        pluginData: withLottie(frame, inInstance ? { ...lottie, detached: true } : null)
      })
      if (inInstance) refreshInstanceOverrideValues(ctx.graph, frameId, ['pluginData'])
    })
    ctx.requestRender()
  }

  return { resetLottie, detachLottie }
}
