import { pick } from 'es-toolkit'

import type { Effect, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { imageDataURL } from '@open-pencil/scene-graph/images'
import {
  AROUND_SHADER_FRAME,
  shaderEffectFrame,
  shaderOfPaint
} from '@open-pencil/scene-graph/shaders'

import type { DesignElement, DesignNode, DesignStyleDeclaration } from '../types'
import { becomeContainingBlock, boxPlacement } from './position'

/** A shader layer contains what plays behind its content, beneath everything it holds. */
export function addShaderLayerStyle(style: DesignStyleDeclaration): void {
  becomeContainingBlock(style)
  style.isolation = 'isolate'
}

/**
 * The shader a layer's fill draws, which the projection keeps as the shader rather than the
 * image of its still frame: the shader of its first fill, as the projection reads one fill.
 */
export function layerShader(graph: SceneGraph, node: SceneNode): DesignElement['shader'] {
  const fill = node.fills.at(0)
  const shader = fill?.visible ? shaderOfPaint(node, fill) : null
  if (!shader) return undefined
  const bytes = graph.images.get(shader.image)
  const frame = bytes ? imageDataURL(bytes) : undefined
  return { preset: shader.preset, frame }
}

/**
 * The frame `node`'s visible Shader effect last drew, which it is exported as; undefined until one
 * is drawn.
 */
export function shaderEffectFrameBytes(graph: SceneGraph, node: SceneNode): Uint8Array | undefined {
  const frame = shaderEffectFrame(node)
  return frame?.imageHash ? graph.images.get(frame.imageHash) : undefined
}

/**
 * `node`'s effects as a layer drawn as its Shader effect's frame shows them: those the canvas
 * draws around the frame, at their own indices so their variables still match; the frame holds
 * the rest.
 */
export function effectsAroundShaderFrame(node: SceneNode): Effect[] {
  return node.effects.map((effect) =>
    AROUND_SHADER_FRAME.has(effect.type) ? effect : { ...effect, visible: false }
  )
}

const FRAME_CORNERS = [
  'border-radius',
  'border-top-left-radius',
  'border-top-right-radius',
  'border-bottom-right-radius',
  'border-bottom-left-radius'
] as const

/**
 * `projected`, the layer `node` projects to, as the frame its Shader effect last drew, which
 * neither the DOM nor the `shaders` library can draw over content: an `<img>` in the layer's
 * place, as a vector layer's SVG is. Unchanged without a visible Shader effect whose frame was
 * drawn.
 */
export function withShaderEffectFrame(
  graph: SceneGraph,
  node: SceneNode,
  projected: DesignNode | null
): DesignNode | null {
  const bytes = shaderEffectFrameBytes(graph, node)
  if (!bytes || projected?.type !== 'element') return projected
  const { src: _src, ...attrs } = projected.attrs
  const projectedStyle = projected.inlineStyle ?? {}
  // The shadows and blurs around the frame stay; the projection wrote only those for this layer.
  // The corners stay too: the frame shows within the layer's shape, as Figma clips its own.
  const around = pick(projectedStyle, ['box-shadow', 'filter', ...FRAME_CORNERS])
  return {
    type: 'element',
    tagName: 'img',
    attrs: { ...attrs, src: imageDataURL(bytes), alt: '' },
    inlineStyle: { ...boxPlacement(projectedStyle), ...around, 'object-fit': 'fill' },
    sourceSceneNodeId: node.id,
    sourceSceneNode: node,
    children: []
  }
}
