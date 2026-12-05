import type { Canvas } from '@open-pencil/canvaskit'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { isLayerContainer } from '@open-pencil/scene-graph/node-defaults'
import { shaderEffectFrame } from '@open-pencil/scene-graph/shaders'

import { paintFills } from './fills/paint'
import type { SkiaRenderer } from './renderer/skia'

/**
 * Draws the frame of `node`'s Shader effect in place of what the layer and its children draw,
 * since the frame is that through the shader, with the effects drawn behind the layer still drawn
 * behind it. The frame is drawn within the layer's shape already (`clipShaderEffectFrame`), so it
 * fills the layer's box. False, drawing nothing, until a frame is drawn, so the layer draws as it
 * is.
 */
export function drawShaderEffectFrame(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  node: SceneNode
): boolean {
  const frame = shaderEffectFrame(node)
  const image = frame?.imageHash ?? ''
  if (!frame || !(r.images.live.has(image) || graph.images.has(image))) return false
  // A frame or group draws its shadows itself, around its children.
  if (!isLayerContainer(node)) r.renderEffects(canvas, node, graph, 'behind')
  paintFills(r, [frame], node, graph, () =>
    canvas.drawRect(r.ck.LTRBRect(0, 0, node.width, node.height), r.fillPaint)
  )
  return true
}
