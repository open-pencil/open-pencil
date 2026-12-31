import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { imageDataURL } from '@open-pencil/scene-graph/images'

import { cropsPicture, pictureFill } from './picture'

const DOM_CSS_PLUGIN_ID = 'open-pencil-dom-css'
const IMAGE_SOURCE_URL_KEY = 'image-source-url'

/**
 * The address of an imported picture that could not be read. A picture painted on the layer since,
 * drawn as its background, takes its place.
 */
function imageSourceURL(node: SceneNode): string | undefined {
  const paintsBackground =
    !pictureFill(node) && node.fills.some((fill) => fill.visible && fill.type === 'IMAGE')
  if (paintsBackground) return undefined
  return node.pluginData.find(
    (entry) => entry.pluginId === DOM_CSS_PLUGIN_ID && entry.key === IMAGE_SOURCE_URL_KEY
  )?.value
}

export function attrsForNode(
  graph: SceneGraph,
  node: SceneNode,
  includeSourceIds: boolean
): Record<string, string> {
  const attrs: Record<string, string> = includeSourceIds
    ? { 'data-open-pencil-node-id': node.id }
    : {}
  const sourceURL = imageSourceURL(node)
  if (sourceURL) attrs.src = sourceURL
  const fill = pictureFill(node)
  // A layer with children draws its picture as its background, and a crop as an element inside.
  if (!fill?.imageHash || node.childIds.length > 0 || cropsPicture(node)) return attrs
  const bytes = graph.images.get(fill.imageHash)
  if (!bytes) return attrs
  return { ...attrs, src: imageDataURL(bytes) }
}

export function tagNameForNode(node: SceneNode): string {
  if (node.type === 'SECTION') return 'section'
  if (cropsPicture(node)) return 'div'
  if ((pictureFill(node) || imageSourceURL(node)) && node.childIds.length === 0) return 'img'
  return 'div'
}
