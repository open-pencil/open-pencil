import type { Effect, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { getNodeLocalMatrix } from '@open-pencil/scene-graph/coordinate'
import { nodeHasRadius, nodeHasSmoothCorners } from '@open-pencil/scene-graph/corners'
import type { VisualBounds } from '@open-pencil/scene-graph/geometry'
import { paintOrder } from '@open-pencil/scene-graph/layout'
import { readLottie } from '@open-pencil/scene-graph/lottie'
import { isVisibleMask } from '@open-pencil/scene-graph/masks'
import Matrix from '@open-pencil/scene-graph/matrix'
import type { Mat3 } from '@open-pencil/scene-graph/matrix'
import { clipsChildren } from '@open-pencil/scene-graph/node-defaults'
import { isDrawnTilted, layerTilt, sharesSpace } from '@open-pencil/scene-graph/transform3d'

import {
  backdropReach,
  computeContentBounds,
  isTranslation,
  worldNodeVisualBounds
} from '#core/canvas/renderer/visual-bounds'
import { shadowIncludesChildren } from '#core/canvas/shadows/silhouette'
import { isFiniteVisualBounds } from '#core/geometry/render-bounds'

export type RenderChunkKind = 'self' | 'subtree'

export interface RenderChunkContext {
  parentTransform: Mat3
  /**
   * The world box left by every clipping ancestor that is only translated and square-cornered,
   * the usual frame, so a record clips to it with one call; null when none clips so.
   */
  clipRect: VisualBounds | null
  /** Clipping ancestors that are rotated, flipped, scaled, or rounded, clipped under their matrix. */
  ancestorClipIds: string[]
  /** Whether a layer holding the chunk is seen edge-on or from a hidden back, so it draws nothing. */
  hidden: boolean
}

export interface RenderChunk {
  id: string
  nodeId: string
  kind: RenderChunkKind
  context: RenderChunkContext
  interruptible: boolean
  /** Draw order across the page: the page child's position, then the order within its subtree. */
  painterOrder: number
  /** The page child whose subtree holds the chunk; a structural edit rebuilds that subtree alone. */
  topId: string
  localOrder: number
  minX: number
  minY: number
  maxX: number
  maxY: number
  nodeCount: number
  estimatedCost: number
  /**
   * How far past the chunk's bounds its glass or background blur reads the canvas, in page
   * units, so a tile it draws into renders that much around itself; 0 for most chunks.
   */
  backdropReach: number
}

export interface RenderChunkBuildStats {
  nodesVisited: number
  chunksBuilt: number
  maximumChunkNodes: number
  maximumAtomicChunkNodes: number
  oversizedAtomicChunks: number
}

export const MAX_CHUNK_NODES = 32
/** Painter orders of one page child's chunks fit under those of the next. */
export const PAINTER_ORDER_SPAN = 2 ** 24

export function painterOrderOf(topIndex: number, localOrder: number): number {
  return topIndex * PAINTER_ORDER_SPAN + localOrder
}

/**
 * Whether a layer is a Lottie frame, which may draw its file in place of everything it holds, so
 * its layers are drawn with it, and a change to any of them can change all it draws.
 */
const isLottieFrame = (node: SceneNode) => node.pluginData.length > 0 && readLottie(node) !== null

export function nodeRequiresAtomicChunk(graph: SceneGraph, node: SceneNode): boolean {
  const isolated =
    node.opacity < 1 ||
    (node.blendMode !== 'NORMAL' && node.blendMode !== 'PASS_THROUGH') ||
    node.effects.some(
      (effect) =>
        effect.visible &&
        (effect.type === 'LAYER_BLUR' ||
          effect.type === 'FOREGROUND_BLUR' ||
          effect.type === 'BACKGROUND_BLUR' ||
          effect.type === 'GLASS' ||
          // A texture roughens what the layer and its children draw together, and noise grains
          // only what they cover together.
          effect.type === 'TEXTURE' ||
          effect.type === 'NOISE' ||
          // A shader's frame stands in for everything the layer and its children draw.
          (effect.type === 'SHADER' && effect.shader !== undefined))
    )
  const hasMasks = node.childIds.some((childId) => {
    const child = graph.getNode(childId)
    return child !== undefined && isVisibleMask(child)
  })
  // Layers that share a 3D space cover one another by depth, not in the order they are painted.
  return isolated || hasMasks || isLottieFrame(node) || sharesSpace(node)
}

/**
 * Whether a container's effect draws from what its children draw. A drop shadow does unless the
 * container's own fill covers everything they draw, as a card's or a spec's does, when it is cast
 * from the fill alone; every other effect does.
 */
function drawsFromChildren(graph: SceneGraph, container: SceneNode, effect: Effect): boolean {
  return effect.type !== 'DROP_SHADOW' || shadowIncludesChildren(graph, container)
}

/**
 * Whether what a container draws depends on more of a child than the child's own bounds: a
 * boolean operation draws its result from its operands, layers in a 3D space cover one another by
 * depth, a mask clips the layers above it (hidden
 * or not, as a change may be what hid it), and effects drawn from children spread past them.
 */
function drawsBeyondChild(graph: SceneGraph, container: SceneNode): boolean {
  return (
    container.type === 'BOOLEAN_OPERATION' ||
    sharesSpace(container) ||
    container.effects.some(
      (effect) => effect.visible && drawsFromChildren(graph, container, effect)
    ) ||
    container.childIds.some((childId) => graph.getNode(childId)?.isMask === true) ||
    isLottieFrame(container)
  )
}

/**
 * Whether a change to `node`, inside the subtree chunk rooted at `rootId`, draws only where the
 * layer itself draws: neither it nor any container up to the root draws beyond it. Then the rest
 * of the chunk draws as before, so only the layer's own bounds change.
 */
export function changeStaysWithinLayer(
  graph: SceneGraph,
  node: SceneNode,
  rootId: string
): boolean {
  if (node.id === rootId || node.isMask) return false
  const seen = new Set<string>()
  let parent = node.parentId ? graph.getNode(node.parentId) : undefined
  while (parent && !seen.has(parent.id)) {
    seen.add(parent.id)
    if (drawsBeyondChild(graph, parent)) return false
    if (parent.id === rootId) return true
    parent = parent.parentId ? graph.getNode(parent.parentId) : undefined
  }
  return false
}

export function shouldSplit(graph: SceneGraph, node: SceneNode, descendantCount: number): boolean {
  return (
    node.childIds.length > 0 &&
    descendantCount > MAX_CHUNK_NODES &&
    !nodeRequiresAtomicChunk(graph, node)
  )
}

export function estimateCost(nodeCount: number, node: SceneNode): number {
  const visibleEffects = node.effects.filter((effect) => effect.visible).length
  return nodeCount + visibleEffects * 8
}

export function subtreeBounds(graph: SceneGraph, nodeId: string) {
  return computeContentBounds(graph, [nodeId])
}

export function indexableChunkBounds(
  graph: SceneGraph,
  node: SceneNode,
  kind: RenderChunkKind
): VisualBounds | null {
  const bounds =
    kind === 'subtree' ? subtreeBounds(graph, node.id) : worldNodeVisualBounds(graph, node)
  if (bounds && isFiniteVisualBounds(bounds)) return bounds
  // A layer wholly behind the viewer keeps its chunk, so the edit that brings it back draws it.
  return node.visible && isDrawnTilted(graph, node) ? { minX: 0, minY: 0, maxX: 0, maxY: 0 } : null
}

/** One walk from the root composes the parent's transform and gathers the clips on the way. */
export function chunkContext(graph: SceneGraph, node: SceneNode): RenderChunkContext {
  const chain: SceneNode[] = []
  let parent = node.parentId ? graph.getNode(node.parentId) : undefined
  while (parent) {
    chain.push(parent)
    parent = parent.parentId ? graph.getNode(parent.parentId) : undefined
  }
  let matrix = Matrix.identity()
  let clipRect: VisualBounds | null = null
  const ancestorClipIds: string[] = []
  let hidden = false
  for (let index = chain.length - 1; index >= 0; index--) {
    const ancestor = chain[index]
    const tilt = layerTilt(graph, ancestor)
    if (tilt) {
      matrix = Matrix.multiply(matrix, tilt.matrix)
      hidden ||= !tilt.shows
    }
    matrix = Matrix.multiply(matrix, getNodeLocalMatrix(ancestor))
    if (!clipsChildren(ancestor)) continue
    if (isTranslation(matrix) && !nodeHasRadius(ancestor) && !nodeHasSmoothCorners(ancestor)) {
      const box = {
        minX: matrix[2],
        minY: matrix[5],
        maxX: matrix[2] + ancestor.width,
        maxY: matrix[5] + ancestor.height
      }
      clipRect = clipRect
        ? {
            minX: Math.max(clipRect.minX, box.minX),
            minY: Math.max(clipRect.minY, box.minY),
            maxX: Math.min(clipRect.maxX, box.maxX),
            maxY: Math.min(clipRect.maxY, box.maxY)
          }
        : box
    } else {
      ancestorClipIds.push(ancestor.id)
    }
  }
  return { parentTransform: matrix, clipRect, ancestorClipIds, hidden }
}

export function countDescendants(graph: SceneGraph, nodeIds: string[]) {
  const counts = new Map<string, number>()
  let visited = 0
  const stack: Array<{ nodeId: string; expanded: boolean }> = nodeIds.map((nodeId) => ({
    nodeId,
    expanded: false
  }))
  while (stack.length > 0) {
    const entry = stack.pop()
    if (!entry) continue
    const node = graph.getNode(entry.nodeId)
    if (!node?.visible) continue
    if (!entry.expanded) {
      visited++
      stack.push({ nodeId: entry.nodeId, expanded: true })
      for (const childId of node.childIds) stack.push({ nodeId: childId, expanded: false })
      continue
    }
    let count = 1
    for (const childId of node.childIds) count += counts.get(childId) ?? 0
    counts.set(node.id, count)
  }
  return { counts, visited }
}

/**
 * The chunks of `rootId`'s subtree in draw order, each numbered by `order` from its position in
 * that order; `topId` is the page child the subtree lies under.
 */
export function buildChunks(
  graph: SceneGraph,
  rootId: string,
  topId: string,
  topIndex: number,
  counts: Map<string, number>
) {
  const chunks: RenderChunk[] = []
  let position = 0
  const stack = [rootId]
  while (stack.length > 0) {
    const nodeId = stack.pop()
    if (!nodeId) continue
    const node = graph.getNode(nodeId)
    if (!node?.visible) continue
    const descendantCount = counts.get(nodeId) ?? 1
    const split = shouldSplit(graph, node, descendantCount)
    const kind: RenderChunkKind = split ? 'self' : 'subtree'
    const bounds = indexableChunkBounds(graph, node, kind)
    if (bounds) {
      const nodeCount = split ? 1 : descendantCount
      chunks.push({
        id: `${nodeId}:${kind}`,
        nodeId,
        kind,
        context: chunkContext(graph, node),
        interruptible: split || !nodeRequiresAtomicChunk(graph, node),
        painterOrder: painterOrderOf(topIndex, position),
        topId,
        localOrder: position++,
        ...bounds,
        nodeCount,
        estimatedCost: estimateCost(nodeCount, node),
        backdropReach: backdropReach(graph, node, !split)
      })
    }
    if (!split) continue
    const order = paintOrder(node)
    for (let childIndex = order.length - 1; childIndex >= 0; childIndex--) {
      const childId = order[childIndex]
      if (childId) stack.push(childId)
    }
  }
  return chunks
}
