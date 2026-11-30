import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { imageDataURL } from '@open-pencil/scene-graph/images'
import { shaderEffectFrame, shaderOfPaint } from '@open-pencil/scene-graph/shaders'

import type { DesignElement, DesignNode } from '../types'
import { boxPlacement } from './position'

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
  const frame = shaderEffectFrame(node)
  const bytes = frame?.imageHash ? graph.images.get(frame.imageHash) : undefined
  if (!bytes || projected?.type !== 'element') return projected
  const { src: _src, ...attrs } = projected.attrs
  return {
    type: 'element',
    tagName: 'img',
    attrs: { ...attrs, src: imageDataURL(bytes), alt: '' },
    inlineStyle: { ...boxPlacement(projected.inlineStyle ?? {}), 'object-fit': 'fill' },
    sourceSceneNodeId: node.id,
    sourceSceneNode: node,
    children: []
  }
}
