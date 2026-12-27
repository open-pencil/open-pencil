import { readMeshPaints } from '@open-pencil/scene-graph/mesh'

import { drawNodeMeshFrames, nodesWithStaleMeshFrames } from '#core/canvas/mesh/frame'
import { getCanvasKit } from '#core/canvaskit'
import type { EditorContext } from '#core/editor/types'

/** How long a layer must keep its mesh and size before its frame is drawn again. */
const SETTLE_MS = 150

/** Fields whose change can leave a mesh's frame out of date. */
const FRAME_FIELDS = ['fills', 'strokes', 'pluginData', 'width', 'height'] as const

/**
 * Keeps every mesh paint's still frame drawn for its mesh and its layer's size, for Figma and the
 * formats that read only images; the canvas draws the mesh itself. A frame is redrawn once a
 * layer settles after an edit (`drawNodeMeshFrames`).
 */
export function createMeshFrames(ctx: EditorContext) {
  const pending = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | null = null
  let drawing: Promise<void> | null = null
  let disposed = false

  function schedule(id: string) {
    if (disposed) return
    pending.add(id)
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      void drain()
    }, SETTLE_MS)
  }

  async function drawPending() {
    const ck = await getCanvasKit()
    for (const id of pending) {
      if (disposed) return
      pending.delete(id)
      for (const image of drawNodeMeshFrames(ck, ctx.graph, id)) {
        for (const renderer of ctx.getRenderers()) renderer.forgetImage(image)
      }
    }
  }

  /** Draws what is pending, after any drawing already under way. */
  async function drain(): Promise<void> {
    if (drawing) {
      await drawing
      return drain()
    }
    if (pending.size === 0 || disposed) return
    drawing = drawPending()
      .catch((error: unknown) => {
        // A frame that fails to draw keeps the one it has, and the next edit tries again.
        console.warn('Could not draw a mesh frame', error)
      })
      .finally(() => {
        drawing = null
      })
    await drawing
  }

  const stopCreated = ctx.onEditorEvent('node:created', (node) => {
    if (readMeshPaints(node).length > 0) schedule(node.id)
  })
  const stopUpdated = ctx.onEditorEvent('node:updated', (id, changes) => {
    if (!FRAME_FIELDS.some((field) => field in changes)) return
    const node = ctx.graph.getNode(id)
    if (node && readMeshPaints(node).length > 0) schedule(id)
  })
  // A document read from a file, such as a `.pen` one, may hold meshes without frames.
  const stopReplaced = ctx.onEditorEvent('graph:replaced', () => {
    pending.clear()
    for (const id of nodesWithStaleMeshFrames(ctx.graph)) schedule(id)
  })

  /** Resolves once every mesh frame waiting to be drawn has been drawn. */
  async function settleMeshFrames(): Promise<void> {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    for (const id of nodesWithStaleMeshFrames(ctx.graph)) pending.add(id)
    await drain()
  }

  /** Stops drawing frames: nothing pending is drawn, and nothing changes the document after. */
  function disposeMeshFrames() {
    disposed = true
    if (timer) clearTimeout(timer)
    timer = null
    pending.clear()
    stopCreated()
    stopUpdated()
    stopReplaced()
  }

  return { settleMeshFrames, disposeMeshFrames }
}
