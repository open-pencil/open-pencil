import type { Canvas } from '@open-pencil/canvaskit'
import type { BlendMode, SceneGraph, SceneNode, VectorNetwork } from '@open-pencil/scene-graph'

import { animatedNode, effectiveOpacity, heldBackByMotion } from '#core/canvas/layer-motion'
import { isRecordingPatternTile } from '#core/canvas/patterns/tiles'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import type { RenderOverlays } from '#core/canvas/renderer/types'
import { backdropReach } from '#core/canvas/renderer/visual-bounds'
import { showsBackgroundBlur } from '#core/geometry/shadows'

import { needsIsolatedBlendLayer, saveBlendedLayer, saveLayerOverBackdrop } from './modes'

interface Blendable {
  visible: boolean
  blendMode?: BlendMode
}

function anyBlends(paints: readonly Blendable[] | undefined): boolean {
  if (!paints) {
    return false
  }
  for (const paint of paints) {
    if (paint.visible && needsIsolatedBlendLayer(paint.blendMode)) {
      return true
    }
  }
  return false
}

function regionFillsBlend(network: VectorNetwork | null): boolean {
  if (!network) {
    return false
  }
  for (const region of network.regions) {
    if (anyBlends(region.fills)) {
      return true
    }
  }
  return false
}

function styleRunsBlend(node: SceneNode): boolean {
  for (const run of node.styleRuns) {
    if (anyBlends(run.style.fills) || anyBlends(run.style.textDecorationFills)) {
      return true
    }
  }
  return false
}

function paintsBlend(node: SceneNode): boolean {
  return (
    anyBlends(node.fills) ||
    anyBlends(node.strokes) ||
    anyBlends(node.effects) ||
    anyBlends(node.textDecorationFills) ||
    regionFillsBlend(node.vectorNetwork) ||
    styleRunsBlend(node)
  )
}

function opensIsolatedLayer(node: SceneNode, opacity = node.opacity): boolean {
  return opacity < 1 && node.blendMode !== 'PASS_THROUGH'
}

function ownEffectsSeeBackdrop(graph: SceneGraph, node: SceneNode): boolean {
  for (const effect of node.effects) {
    if (!effect.visible) {
      continue
    }
    if (effect.type === 'GLASS') {
      return true
    }
    if (effect.type === 'BACKGROUND_BLUR' && showsBackgroundBlur(graph, node)) {
      return true
    }
  }
  return false
}

function normalEffectsFadeOverBackdrop(
  graph: SceneGraph,
  node: SceneNode,
  overlays?: RenderOverlays
): boolean {
  // Keep NORMAL isolation when the node's own paints or children blend; only fade over the backdrop
  // when its sole backdrop dependency is an active BACKGROUND_BLUR or GLASS effect.
  return (
    node.blendMode === 'NORMAL' &&
    ownEffectsSeeBackdrop(graph, node) &&
    !paintsBlend(node) &&
    !childrenDrawWithBackdrop(graph, node, overlays)
  )
}

function childDrawsWithBackdrop(
  graph: SceneGraph,
  child: SceneNode,
  overlays?: RenderOverlays
): boolean {
  const effective = overlays ? animatedNode(child, overlays) : child
  if (!effective.visible || (overlays && heldBackByMotion(effective, overlays))) {
    return false
  }
  if (needsIsolatedBlendLayer(effective.blendMode)) {
    return true
  }
  const opacity = overlays ? effectiveOpacity(effective, overlays) : effective.opacity
  if (opensIsolatedLayer(effective, opacity)) {
    return normalEffectsFadeOverBackdrop(graph, effective, overlays)
  }
  return (
    paintsBlend(effective) ||
    ownEffectsSeeBackdrop(graph, effective) ||
    childrenDrawWithBackdrop(graph, effective, overlays)
  )
}

function childrenDrawWithBackdrop(
  graph: SceneGraph,
  node: SceneNode,
  overlays?: RenderOverlays
): boolean {
  for (const childId of node.childIds) {
    const child = graph.getNode(childId)
    if (child?.visible && !child.isMask && childDrawsWithBackdrop(graph, child, overlays)) {
      return true
    }
  }
  return false
}

function insideBackdropFreeLayer(r: SkiaRenderer): boolean {
  // Skia's PDF backend falls back runtime blenders to SrcOver, except inside rasterized pattern tiles.
  return (r.drawingPDF && !isRecordingPatternTile(r)) || (r.backdropFreeLayers.at(-1) ?? false)
}

export function nodesDrawWithBackdrop(
  r: SkiaRenderer,
  graph: SceneGraph,
  nodeIds: readonly string[],
  overlays?: RenderOverlays
): boolean {
  if (insideBackdropFreeLayer(r)) {
    return false
  }
  for (const nodeId of nodeIds) {
    const node = graph.getNode(nodeId)
    if (node?.visible && childDrawsWithBackdrop(graph, node, overlays)) {
      return true
    }
  }
  return false
}

export function nodesBackdropReach(graph: SceneGraph, nodeIds: readonly string[]): number {
  let reach = 0
  for (const nodeId of nodeIds) {
    const node = graph.getNode(nodeId)
    if (node?.visible) {
      reach = Math.max(reach, backdropReach(graph, node, true))
    }
  }
  return reach
}

export function maskRunBackdrop(r: SkiaRenderer, graph: SceneGraph, overlays?: RenderOverlays) {
  return {
    blendsWithBackdrop: (maskedIds: readonly string[]) =>
      nodesDrawWithBackdrop(r, graph, maskedIds, overlays),
    backdropReach: (maskedIds: readonly string[]) => nodesBackdropReach(graph, maskedIds)
  }
}

function fadesOverBackdrop(
  r: SkiaRenderer,
  graph: SceneGraph,
  node: SceneNode,
  opacity: number,
  overlays?: RenderOverlays
): boolean {
  if (opacity >= 1 || insideBackdropFreeLayer(r)) {
    return false
  }
  if (node.blendMode === 'PASS_THROUGH') {
    return (
      paintsBlend(node) ||
      ownEffectsSeeBackdrop(graph, node) ||
      childrenDrawWithBackdrop(graph, node, overlays)
    )
  }
  return normalEffectsFadeOverBackdrop(graph, node, overlays)
}

function saveNodeLayer(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  node: SceneNode,
  opacity: number,
  bounds: Float32Array | null,
  overlays?: RenderOverlays
): void {
  const fades = fadesOverBackdrop(r, graph, node, opacity, overlays)
  r.backdropFreeLayers.push(node.blendMode === 'PASS_THROUGH' && !fades)
  if (fades) {
    const reach = backdropReach(graph, node, true)
    saveLayerOverBackdrop(r, canvas, r.opacityPaint, opacity, bounds, reach)
    return
  }
  r.opacityPaint.setAlphaf(opacity)
  saveBlendedLayer(r, canvas, r.opacityPaint, node.blendMode, bounds)
}

export function withNodeLayer(
  r: SkiaRenderer,
  canvas: Canvas,
  graph: SceneGraph,
  node: SceneNode,
  opacity: number,
  bounds: Float32Array | null,
  draw: () => void,
  overlays?: RenderOverlays
): void {
  const depth = r.backdropFreeLayers.length
  const saveCount = canvas.getSaveCount()
  try {
    saveNodeLayer(r, canvas, graph, node, opacity, bounds, overlays)
    draw()
  } finally {
    canvas.restoreToCount(saveCount)
    r.backdropFreeLayers.length = depth
    r.opacityPaint.setAlphaf(1)
    r.opacityPaint.setBlendMode(r.ck.BlendMode.SrcOver)
  }
}
