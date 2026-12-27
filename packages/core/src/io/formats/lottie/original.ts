import type { SceneGraph } from '@open-pencil/scene-graph'
import { isLottieModified, readLottie } from '@open-pencil/scene-graph/lottie'

import { dotLottieArchive } from './dotlottie'
import { readLottieSource, type LottieSource } from './source'

/**
 * The file a Lottie frame was imported from, read, while its layers and tracks are as imported;
 * null when the layer is not one, was edited, or its file is no longer kept.
 */
export function originalLottie(graph: SceneGraph, nodeId: string): LottieSource | null {
  const node = graph.getNode(nodeId)
  const lottie = node && readLottie(node)
  if (!node || !lottie || isLottieModified(graph, node)) return null
  const bytes = graph.images.get(lottie.source)
  return bytes ? readLottieSource(bytes) : null
}

/** The original file of an unedited Lottie frame as Lottie JSON; see `originalLottie`. */
export function originalLottieJSON(graph: SceneGraph, nodeId: string): string | null {
  const original = originalLottie(graph, nodeId)
  if (!original) return null
  return original.format === 'json'
    ? new TextDecoder().decode(original.bytes)
    : JSON.stringify(original.animation)
}

/** The original file of an unedited Lottie frame as a `.lottie` archive; see `originalLottie`. */
export function originalDotLottie(graph: SceneGraph, nodeId: string): Uint8Array | null {
  const original = originalLottie(graph, nodeId)
  if (!original) return null
  return original.format === 'lottie' ? original.bytes : dotLottieArchive(original.animation)
}
