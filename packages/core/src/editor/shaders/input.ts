import type { Canvas } from '@open-pencil/canvaskit'
import type { SceneGraph, SceneNode, Stroke } from '@open-pencil/scene-graph'
import type { Size } from '@open-pencil/scene-graph/primitives'
import { SHADER_EFFECT_INPUT } from '@open-pencil/scene-graph/shaders'

import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { createCanvasKitRasterCodec } from '#core/io/formats/raster/pixels'
import {
  type RasterPixels,
  type RasterTarget,
  renderToBytes,
  renderToPixels
} from '#core/io/formats/raster/surface'
import { extractExportGraph } from '#core/io/subgraph'

const OPAQUE_BLACK = { r: 0, g: 0, b: 0, a: 1 }

/**
 * `nodeId` alone on a page of its own copy of `graph`, upright at the origin, opaque and unblended,
 * drawn at `pixels` scaled to fill them; `change` makes what is drawn of it. Null without it.
 */
function layerTarget(
  renderer: SkiaRenderer,
  graph: SceneGraph,
  nodeId: string,
  pixels: Size,
  change: (graph: SceneGraph, node: SceneNode) => void
): RasterTarget | null {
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
    blendMode: 'PASS_THROUGH'
  })
  change(extracted.graph, node)
  extracted.graph.clearAbsPosCache()
  const width = Math.max(1, Math.round(pixels.width))
  const height = Math.max(1, Math.round(pixels.height))
  const { ck } = renderer
  return {
    graph: extracted.graph,
    pageId: page.id,
    width,
    height,
    setup: (canvas: Canvas) => {
      canvas.clear(ck.TRANSPARENT)
      canvas.scale(width / source.width, height / source.height)
    }
  }
}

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
  const target = layerTarget(renderer, graph, nodeId, pixels, (_graph, node) => {
    node.effects = node.effects.filter((effect) => SHADER_EFFECT_INPUT.has(effect.type))
  })
  if (!target) return null
  return renderer.withoutTextEdit(() =>
    renderToBytes(renderer.ck, renderer, target, { format: 'PNG', quality: 100 })
  )
}

/**
 * `node` reduced to where it has geometry, drawn opaque: its whole fill area whatever its fills
 * show, and the stroke it draws. A group or boolean is its children's; any other layer is its own
 * shape, a frame's children left out.
 */
function asSilhouette(graph: SceneGraph, node: SceneNode): void {
  const drawn = node.strokes.find((stroke) => stroke.visible && stroke.weight > 0)
  const stroke: Stroke | undefined = drawn && {
    type: 'SOLID',
    color: OPAQUE_BLACK,
    opacity: 1,
    visible: true,
    weight: drawn.weight,
    align: drawn.align,
    cap: drawn.cap,
    join: drawn.join,
    dashPattern: drawn.dashPattern
  }
  const group = node.type === 'GROUP'
  Object.assign(node, {
    fills: group ? [] : [{ type: 'SOLID', color: OPAQUE_BLACK, opacity: 1, visible: true }],
    strokes: stroke && !group ? [stroke] : [],
    effects: [],
    opacity: 1,
    boundVariables: {}
  })
  if (!group && node.type !== 'BOOLEAN_OPERATION') {
    node.childIds = []
    return
  }
  for (const id of node.childIds) {
    const child = graph.getNode(id)
    if (child) asSilhouette(graph, child)
  }
}

/**
 * `frame`, a Shader effect's encoded frame for `nodeId`, kept only within its layer's shape and
 * stroke, a group's within its children's, as Figma clips its own shader effects: the canvas,
 * exports and a `.fig` then all show the same pixels. The frame as it is where the shape fills its
 * box or cannot be drawn.
 */
export function clipShaderEffectFrame(
  renderer: SkiaRenderer,
  graph: SceneGraph,
  nodeId: string,
  frame: Uint8Array
): Uint8Array {
  const codec = createCanvasKitRasterCodec(renderer.ck)
  const decoded = codec.decode(frame)
  if (!decoded) return frame
  const target = layerTarget(renderer, graph, nodeId, decoded, asSilhouette)
  const silhouette: RasterPixels | null = target
    ? renderer.withoutTextEdit(() => renderToPixels(renderer.ck, renderer, target))
    : null
  if (!silhouette || silhouette.width !== decoded.width || silhouette.height !== decoded.height)
    return frame
  const { data } = decoded
  let clipped = false
  for (let alpha = 3; alpha < data.length; alpha += 4) {
    const coverage = silhouette.data[alpha]
    if (coverage === 255) continue
    data[alpha] = Math.round((data[alpha] * coverage) / 255)
    clipped = true
  }
  return clipped ? (codec.encodePNG(decoded) ?? frame) : frame
}
