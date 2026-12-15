import type { LottieFileSource } from '@open-pencil/dom-css/export'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { dataURL } from '@open-pencil/scene-graph/images'
import { readLottie } from '@open-pencil/scene-graph/lottie'

import type { IOContext } from '#core/io/types'

import { dotLottieFile } from './adapter'
import { lottieMimeType } from './media'
import { originalLottie } from './original'

/**
 * The layers marked as animations among `rootIds` and inside them, and inside the components
 * their instances draw, whole sets included, which component export generates beside them.
 */
function markedLayers(graph: SceneGraph, rootIds: readonly string[]): string[] {
  const marked: string[] = []
  const visited = new Set<string>()
  const visit = (id: string) => {
    if (visited.has(id)) return
    visited.add(id)
    const node = graph.getNode(id)
    if (!node) return
    if (readLottie(node)) marked.push(id)
    else for (const child of node.childIds) visit(child)
    const main =
      node.type === 'INSTANCE' && node.componentId ? graph.getNode(node.componentId) : undefined
    const set = main?.parentId ? graph.getNode(main.parentId) : undefined
    if (main) visit(set?.type === 'COMPONENT_SET' ? set.id : main.id)
  }
  for (const id of rootIds) visit(id)
  return marked
}

/** A marked layer's file as a data URL: the one it came from while unedited, else built again. */
async function lottieFile(
  graph: SceneGraph,
  nodeId: string,
  context: IOContext | undefined
): Promise<string | null> {
  const original = originalLottie(graph, nodeId)
  if (original) return dataURL(original.bytes, lottieMimeType(original.format))
  try {
    // The page draws the frame around the animation, its look and motion included.
    const built = await dotLottieFile(
      { graph, target: { scope: 'node', nodeId } },
      { contentOnly: true },
      context
    )
    return dataURL(built.data, lottieMimeType('lottie'))
  } catch {
    // A layer with nothing to draw has no animation to play, and stays its layers.
    return null
  }
}

/**
 * The Lottie file each layer marked as an animation among `rootIds` plays when exported as
 * code, which a Lottie player draws in place of its layers; undefined when none is marked.
 */
export async function lottieFileSource(
  graph: SceneGraph,
  rootIds: readonly string[],
  context?: IOContext
): Promise<LottieFileSource | undefined> {
  const marked = markedLayers(graph, rootIds)
  if (marked.length === 0) return undefined
  const files = new Map<string, string>()
  for (const id of marked) {
    const file = await lottieFile(graph, id, context)
    if (file) files.set(id, file)
  }
  return (_graph, node) => files.get(node.id)
}
