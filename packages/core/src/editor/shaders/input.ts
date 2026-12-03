import type { SceneGraph } from '@open-pencil/scene-graph'
import type { Size } from '@open-pencil/scene-graph/primitives'
import { SHADER_EFFECT_INPUT } from '@open-pencil/scene-graph/shaders'

import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { renderToBytes } from '#core/io/formats/raster/surface'
import { extractExportGraph } from '#core/io/subgraph'

/**
 * What a Shader effect on `nodeId` draws through its shader: the layer and its children in its own
 * box at `pixels`, upright and opaque, with only the effects it takes in, encoded as PNG. The
 * canvas's opacity and blending stay outside, as the effects around the frame do. Null when there
 * is nothing to draw.
 */
export function renderShaderEffectInput(
  renderer: SkiaRenderer,
  graph: SceneGraph,
  nodeId: string,
  pixels: Size
): Uint8Array | null {
  const source = graph.getNode(nodeId)
  if (!source || source.width <= 0 || source.height <= 0) return null
  const extracted = extractExportGraph(graph, { scope: 'selection', nodeIds: [nodeId] })
  const page = extracted.pageId ? extracted.graph.getNode(extracted.pageId) : undefined
  const node = extracted.graph.getNode(nodeId)
  if (!page || !node) return null
  page.childIds = [node.id]
  Object.assign(node, {
    parentId: page.id,
    x: 0,
    y: 0,
    rotation: 0,
    flipX: false,
    flipY: false,
    opacity: 1,
    blendMode: 'PASS_THROUGH',
    effects: node.effects.filter((effect) => SHADER_EFFECT_INPUT.has(effect.type))
  })
  extracted.graph.clearAbsPosCache()
  const width = Math.max(1, Math.round(pixels.width))
  const height = Math.max(1, Math.round(pixels.height))
  const { ck } = renderer
  return renderer.withoutTextEdit(() =>
    renderToBytes(
      ck,
      renderer,
      {
        graph: extracted.graph,
        pageId: page.id,
        width,
        height,
        setup: (canvas) => {
          canvas.clear(ck.TRANSPARENT)
          canvas.scale(width / source.width, height / source.height)
        }
      },
      { format: 'PNG', quality: 100 }
    )
  )
}
