import { isEqual } from 'es-toolkit/predicate'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  isMeshFrameCurrent,
  meshOfPaint,
  readMeshPaints,
  withMeshPaints,
  type MeshPaint
} from '@open-pencil/scene-graph/mesh'
import { stillFramePixels, stillContentKey } from '@open-pencil/scene-graph/paints'

import { drawMeshFrame } from '#core/canvas/mesh/frame'
import { getCanvasKit } from '#core/canvaskit'
import type { EditorContext } from '#core/editor/types'

/** How long a layer must keep its mesh and size before its frame is drawn again. */
const SETTLE_MS = 150

/** Fields whose change can leave a mesh's frame out of date. */
const FRAME_FIELDS = ['fills', 'strokes', 'pluginData', 'width', 'height'] as const

/** The meshes `node`'s paints show. */
function shownMeshes(node: SceneNode): MeshPaint[] {
  return [...node.fills, ...node.strokes].flatMap((paint) => {
    const mesh = meshOfPaint(node, paint)
    return mesh ? [mesh] : []
  })
}

function isCurrent(graph: SceneGraph, node: SceneNode, mesh: MeshPaint): boolean {
  return isMeshFrameCurrent(mesh, node) && graph.images.has(mesh.image)
}

/**
 * Keeps every mesh paint's still frame drawn for its mesh and its layer's size, for Figma and the
 * formats that read only images; the canvas draws the mesh itself. A frame is redrawn once a
 * layer settles after an edit, and stored under the image the paint already shows, so undoing
 * an edit keeps paint and mesh together. Not an edit of its own: the frame follows the mesh and
 * size an edit set.
 */
export function createMeshFrames(ctx: EditorContext) {
  const pending = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | null = null
  let drawing: Promise<void> | null = null

  function schedule(id: string) {
    pending.add(id)
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      void drain()
    }, SETTLE_MS)
  }

  async function drawPending() {
    const ck = await getCanvasKit()
    while (pending.size > 0) {
      const [id] = pending
      pending.delete(id)
      const graph = ctx.graph
      const node = graph.getNode(id)
      if (!node) continue
      for (const mesh of shownMeshes(node)) {
        if (isCurrent(graph, node, mesh)) continue
        const size = { width: node.width, height: node.height }
        const bytes = drawMeshFrame(ck, mesh.mesh, stillFramePixels(size))
        if (!bytes) continue
        graph.images.set(mesh.image, bytes)
        for (const renderer of ctx.getRenderers()) renderer.forgetImage(mesh.image)
        const now = graph.getNode(id)
        const current = now && shownMeshes(now).find((item) => item.image === mesh.image)
        if (!now || !current || !isEqual(current.mesh, mesh.mesh)) continue
        graph.updateNode(id, {
          pluginData: withMeshPaints(
            now,
            [...now.fills, ...now.strokes],
            [{ ...current, frame: { ...size, key: stillContentKey(current.mesh) } }]
          )
        })
      }
    }
  }

  /** Draws what is pending, after any drawing already under way. */
  async function drain(): Promise<void> {
    if (drawing) {
      await drawing
      return drain()
    }
    if (pending.size === 0) return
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

  /** Every layer of the document with a mesh whose frame is missing or out of date. */
  function staleNodes(): string[] {
    const graph = ctx.graph
    return [...graph.getAllNodes()].flatMap((node) =>
      readMeshPaints(node).length > 0 &&
      shownMeshes(node).some((mesh) => !isCurrent(graph, node, mesh))
        ? [node.id]
        : []
    )
  }

  ctx.onEditorEvent('node:created', (node) => {
    if (readMeshPaints(node).length > 0) schedule(node.id)
  })
  ctx.onEditorEvent('node:updated', (id, changes) => {
    if (!FRAME_FIELDS.some((field) => field in changes)) return
    const node = ctx.graph.getNode(id)
    if (node && readMeshPaints(node).length > 0) schedule(id)
  })
  // A document read from a file, such as a `.pen` one, may hold meshes without frames.
  ctx.onEditorEvent('graph:replaced', () => {
    pending.clear()
    for (const id of staleNodes()) schedule(id)
  })

  /** Resolves once every mesh frame waiting to be drawn has been drawn. */
  async function settleMeshFrames(): Promise<void> {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    for (const id of staleNodes()) pending.add(id)
    await drain()
  }

  return { settleMeshFrames }
}
