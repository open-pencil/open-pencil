import type { Effect, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { shadowSpreads } from '@open-pencil/scene-graph/geometry'
import { clipsChildren, isLayerContainer } from '@open-pencil/scene-graph/node-defaults'
import { paintShows } from '@open-pencil/scene-graph/paints'
import { regionFills } from '@open-pencil/scene-graph/vector-network'

/** Frames, groups, and the like, whose shadows Figma casts from their children as well. */
export function fillsCastShadow(node: SceneNode): boolean {
  return node.fills.some(paintShows) || regionFills(node.vectorNetwork).some(paintShows)
}

/**
 * Whether the layer's own fills show a background blur: any fill above 0%, or a text run's, so long
 * as the text has a visible fill of its own and so draws at all.
 */
export function fillsShowBackgroundBlur(node: SceneNode): boolean {
  return (
    fillsCastShadow(node) ||
    (node.type === 'TEXT' &&
      node.fills.some((fill) => fill.visible) &&
      node.styleRuns.some((run) => run.style.fills?.some(paintShows)))
  )
}

/**
 * Whether a background blur shows at all. Figma blurs only under painted fills, never strokes: the
 * layer's own, or for a frame or group, its children's too (live-verified).
 */
export function showsBackgroundBlur(graph: SceneGraph, node: SceneNode): boolean {
  if (fillsShowBackgroundBlur(node)) return true
  if (!isLayerContainer(node)) return false
  return node.childIds.some((id) => {
    const child = graph.getNode(id)
    return (
      child !== undefined &&
      child.visible &&
      !child.internalOnly &&
      !child.isMask &&
      child.opacity > 0 &&
      showsBackgroundBlur(graph, child)
    )
  })
}

/**
 * Why a layer's shadows draw no spread, as Figma's Spread field says it: the layer's type never
 * spreads (text, vectors, stars, polygons, lines, booleans), or a frame, group, or component has
 * no visible fill, or it does not clip. Figma desktop, live: an unclipped frame with a fill says it
 * does not clip, a group or an empty clipped frame that it has no fill.
 */
export type ShadowSpreadBlocker = 'type' | 'fill' | 'clip'

/** What keeps a layer's shadows from spreading, or null when they spread. */
export function shadowSpreadBlocker(node: SceneNode): ShadowSpreadBlocker | null {
  if (!isLayerContainer(node)) return shadowSpreads(node) ? null : 'type'
  if (!fillsCastShadow(node)) return 'fill'
  return clipsChildren(node) ? null : 'clip'
}

/**
 * The spread a shadow draws with. Figma draws it only where the shadow follows the layer's own
 * outline: a shape whose type spreads, or a filled frame that clips. An unclipped or empty frame
 * casts its children's silhouette unspread, though its render bounds count the spread.
 */
export function shadowSpread(node: SceneNode, effect: Pick<Effect, 'spread'>): number {
  return shadowSpreadBlocker(node) === null ? effect.spread : 0
}
