import type { Canvas, SkPicture } from '@open-pencil/canvaskit'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import { getDrawnWorldMatrix } from '@open-pencil/scene-graph/transform3d'

import { recordWorldPicture, withWorldViewport } from '#core/canvas/renderer/picture'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { isTranslation } from '#core/canvas/renderer/visual-bounds'
import { clipNodeShape, withNodeOutline } from '#core/canvas/shapes'

import type { RenderChunk } from './index'

export interface RecordedRenderChunk {
  chunk: RenderChunk
  picture: SkPicture
}

/**
 * Clips to an ancestor's outline in world space. A frame that is only translated, the common
 * case, clips its box or rounded box moved into place, one call; a rotated, flipped, or scaled
 * one clips under its matrix and restores it.
 */
export function clipAncestor(r: SkiaRenderer, canvas: Canvas, node: SceneNode, world: Mat3): void {
  if (isTranslation(world)) {
    const tx = world[2]
    const ty = world[5]
    const clipped = withNodeOutline(r, node, (outline) => {
      if (outline.kind === 'rect') {
        canvas.clipRect(
          r.ltrb(tx, ty, tx + node.width, ty + node.height),
          r.ck.ClipOp.Intersect,
          true
        )
        return true
      }
      if (outline.kind === 'rrect') {
        const rrect = outline.rrect.slice()
        rrect[0] += tx
        rrect[1] += ty
        rrect[2] += tx
        rrect[3] += ty
        canvas.clipRRect(rrect, r.ck.ClipOp.Intersect, true)
        return true
      }
      return false
    })
    if (clipped) return
  }
  canvas.concat(world)
  clipNodeShape(r, canvas, node)
  const inverse = Matrix.invert(world)
  if (inverse) canvas.concat(inverse)
}

function drawChunkContent(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  chunk: RenderChunk
): void {
  if (chunk.context.hidden) return
  canvas.save()
  const { clipRect } = chunk.context
  if (clipRect) {
    canvas.clipRect(
      r.ltrb(clipRect.minX, clipRect.minY, clipRect.maxX, clipRect.maxY),
      r.ck.ClipOp.Intersect,
      true
    )
  }
  for (const ancestorId of chunk.context.ancestorClipIds) {
    const ancestor = graph.getNode(ancestorId)
    if (ancestor) clipAncestor(r, canvas, ancestor, getDrawnWorldMatrix(ancestor, graph))
  }
  canvas.concat(chunk.context.parentTransform)
  if (chunk.kind === 'self') r.renderNodeSelf(canvas, graph, chunk.nodeId)
  else r.renderNode(canvas, graph, chunk.nodeId, {}, 0, 0, chunk.context.parentTransform)
  canvas.restore()
}

export function drawRenderChunkDirect(
  renderer: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  chunk: RenderChunk
): void {
  withWorldViewport(renderer, chunk, () => drawChunkContent(renderer, canvas, graph, chunk))
}

export function recordRenderChunk(
  renderer: SkiaRenderer,
  graph: SceneGraph,
  chunk: RenderChunk
): RecordedRenderChunk {
  const picture = recordWorldPicture(renderer, chunk, (canvas) =>
    drawChunkContent(renderer, canvas, graph, chunk)
  )
  return { chunk, picture }
}
