import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { getWorldMatrix } from '@open-pencil/scene-graph/coordinate'
import { intersectVisualBounds, type VisualBounds } from '@open-pencil/scene-graph/geometry'
import { clipsChildren } from '@open-pencil/scene-graph/node-defaults'
import { getDrawnWorldMatrix } from '@open-pencil/scene-graph/transform3d'

import { draws, drawnSubtree, mapVisualBounds } from './render-bounds'

/** The box the node's ancestors clip it to, in page coordinates; `null` when they hide it all. */
function ancestorClip(
  graph: SceneGraph,
  node: SceneNode,
  worldMatrix: typeof getWorldMatrix
): VisualBounds | null | undefined {
  let clip: VisualBounds | null | undefined
  for (let current = node; ;) {
    if (!draws(current, 'figma')) return null
    const parent = current.parentId ? graph.getNode(current.parentId) : undefined
    if (!parent || parent.type === 'CANVAS') return clip
    if (clipsChildren(parent)) {
      const box = mapVisualBounds(worldMatrix(parent, graph), {
        minX: 0,
        minY: 0,
        maxX: parent.width,
        maxY: parent.height
      })
      clip = clip ? intersectVisualBounds(clip, box) : box
      if (!clip) return null
    }
    current = parent
  }
}

function pageRenderBounds(
  graph: SceneGraph,
  node: SceneNode,
  tilted: boolean
): VisualBounds | null {
  const worldMatrix = tilted ? getDrawnWorldMatrix : getWorldMatrix
  const clip = ancestorClip(graph, node, worldMatrix)
  if (clip === null) return null
  const bounds = drawnSubtree(graph, node, worldMatrix(node, graph), clip ?? null, {
    reach: 'figma',
    tilted
  })
  return bounds && bounds.maxX > bounds.minX && bounds.maxY > bounds.minY ? bounds : null
}

/**
 * What a node draws on the page, as Figma's `absoluteRenderBounds` takes it: its subtree's render
 * bounds with `figma` reach, each part held to the boxes of the ancestors that clip it, and 3D
 * transforms left out. `null` when it draws nothing there (Figma desktop 126).
 */
export function absoluteRenderBounds(graph: SceneGraph, node: SceneNode): VisualBounds | null {
  return pageRenderBounds(graph, node, false)
}

/** `absoluteRenderBounds` with 3D transforms, as Figma's exports cover them (live). */
export function exportedRenderBounds(graph: SceneGraph, node: SceneNode): VisualBounds | null {
  return pageRenderBounds(graph, node, true)
}
