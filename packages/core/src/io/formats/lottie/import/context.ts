import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import type { LottieLeftOut } from '@open-pencil/scene-graph/lottie'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import type { TimeOf } from './tracks'

/** Something of a Lottie file the import could not bring in, or brought in only near. */
export interface LottieImportWarning {
  /** The Lottie layer it was on. */
  layerName: string
  /** What was left out, such as `mask`, once per layer. */
  feature: LottieLeftOut
  message: string
}

/** What every part of an import shares: the graph it writes into and what it reports. */
export interface ImportContext {
  graph: SceneGraph
  warn(layerName: string, feature: LottieLeftOut, message: string): void
  /** Stores a picture the file embeds and returns its hash. */
  storeImage(bytes: Uint8Array): string
  /** The composition's assets by their ID: precompositions and pictures. */
  assets: ReadonlyMap<string, unknown>
}

/**
 * Where a Lottie space lands in the layer an import writes into: a point `q` of it is at
 * `origin + scale × q` in the layer's own coordinates. The scale is a layer's or group's own
 * that does not change, applied to what it holds rather than kept on a layer Motion would have
 * to scale.
 */
export interface Space {
  origin: Vector
  scale: Vector
}

export const IDENTITY_SPACE: Space = { origin: { x: 0, y: 0 }, scale: { x: 1, y: 1 } }

/** Where a point of `space` lands in the layer it maps into. */
export function placeIn(space: Space, point: readonly number[]): Vector {
  return {
    x: space.origin.x + space.scale.x * (point[0] ?? 0),
    y: space.origin.y + space.scale.y * (point[1] ?? 0)
  }
}

/** What a part of an import draws into: the layer, how coordinates land in it, and its clock. */
export interface Container {
  nodeId: string
  space: Space
  timeOf: TimeOf
  /** Frames a second of the composition the keyframes count in. */
  frameRate: number
  /** The Lottie layer this is part of, which warnings name. */
  layerName: string
}

/** Moves each direct child of `parentId` by `offset`. */
export function shiftChildren(graph: SceneGraph, parentId: string, offset: Vector): void {
  for (const child of graph.getChildren(parentId))
    graph.updateNode(child.id, { x: child.x + offset.x, y: child.y + offset.y })
}

/** The box the direct children of `parentId` cover, in its coordinates; null when it has none. */
export function childrenBounds(
  graph: SceneGraph,
  parentId: string
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const children: SceneNode[] = graph.getChildren(parentId)
  if (children.length === 0) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const child of children) {
    minX = Math.min(minX, child.x)
    minY = Math.min(minY, child.y)
    maxX = Math.max(maxX, child.x + child.width)
    maxY = Math.max(maxY, child.y + child.height)
  }
  return { minX, minY, maxX, maxY }
}
