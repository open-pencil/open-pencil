import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  createSceneMutationImpact,
  recordSceneMutations,
  type SceneMutationImpact
} from '@open-pencil/scene-graph/mutation-impact'
import { FITTED_CONTAINER_TYPES } from '@open-pencil/scene-graph/node-defaults'

import { createLayoutRunner } from '#core/layout/mutations'

import { flushPendingComponentSync } from './pending-sync'

interface PendingLayout {
  impact: SceneMutationImpact
  flushing: boolean
}

const pendingByGraph = new WeakMap<SceneGraph, PendingLayout>()

function clearImpact(impact: SceneMutationImpact): void {
  for (const ids of Object.values(impact)) ids.clear()
}

function mergeImpact(into: SceneMutationImpact, from: SceneMutationImpact): void {
  for (const key of Object.keys(into) as (keyof SceneMutationImpact)[]) {
    for (const id of from[key]) into[key].add(id)
  }
}

/**
 * Records the graph's edits so that reading geometry lays out what they touched first, as Figma
 * does: a script that fills a child and then reads its width sees the filled width. A graph has
 * one recorder for its lifetime, kept across APIs: a script that failed before its tool laid
 * out its edits leaves them for the next read to lay out.
 */
export function startPendingLayout(graph: SceneGraph): void {
  if (pendingByGraph.has(graph)) return
  const pending: PendingLayout = { impact: createSceneMutationImpact(), flushing: false }
  pendingByGraph.set(graph, pending)
  // Layout's own writes are its result, not new edits.
  recordSceneMutations(graph, pending.impact, () => !pending.flushing && !graph.isApplyingLayout)
}

/** Lays out the edits recorded since the last geometry read. */
export function flushPendingLayout(graph: SceneGraph): void {
  // Instances lay out what their components hold now.
  flushPendingComponentSync(graph)
  const pending = pendingByGraph.get(graph)
  if (!pending || pending.flushing || pending.impact.changedNodeIds.size === 0) return
  const impact = structuredClone(pending.impact)
  clearImpact(pending.impact)
  pending.flushing = true
  try {
    createLayoutRunner(() => graph).runLayoutForImpact(impact)
  } catch (error) {
    // The edits are still unlaid out, so the next read tries again.
    mergeImpact(pending.impact, impact)
    throw error
  } finally {
    pending.flushing = false
  }
}

/**
 * Whether a frame resizing would move or stretch the layer: a constraint other than left or top,
 * or a size that is a share of its parent or viewport, which layout gives it again.
 */
function followsFrameSize(graph: SceneGraph, node: SceneNode): boolean {
  if (node.horizontalConstraint !== 'MIN' || node.verticalConstraint !== 'MIN') {
    return true
  }
  if (node.relativeWidth !== null || node.relativeHeight !== null) {
    return true
  }
  return (
    FITTED_CONTAINER_TYPES.has(node.type) &&
    graph.getChildren(node.id).some((child) => followsFrameSize(graph, child))
  )
}

/** The layer and the layers above it, up to but not including its page. */
function layoutChain(graph: SceneGraph, id: string): string[] {
  const chain: string[] = []
  for (let node = graph.getNode(id); node && node.type !== 'CANVAS';) {
    chain.push(node.id)
    node = node.parentId ? graph.getNode(node.parentId) : undefined
  }
  return chain
}

/**
 * Whether laying out the recorded edits could reach the layer: an edit sits in the same frame as
 * the layer, at any depth, since a layer that grows makes every Hug frame around it grow. Edits
 * in another top-level frame share only the page with it, and leave it where it is.
 */
function editsReach(graph: SceneGraph, impact: SceneMutationImpact, node: SceneNode): boolean {
  const above = new Set(layoutChain(graph, node.id))
  const edited = [...impact.layoutNodeIds, ...impact.currentParentIds, ...impact.previousParentIds]
  return edited.some((id) => layoutChain(graph, id).some((current) => above.has(current)))
}

/**
 * Lays out the recorded edits before a script moves or sizes `node`, when that layout could change
 * where it lands, as Figma lays out a script's edits while it runs: the layer follows its frame's
 * size, or a resize places its children from its own size. A layer pinned left and top, or one
 * an auto layout places, lands the same either way, so its edits wait for the next read: a script
 * that builds many layers lays out once rather than once per layer.
 */
export function flushPendingLayoutBefore(
  graph: SceneGraph,
  node: SceneNode,
  { placesChildren = false }: { placesChildren?: boolean } = {}
): void {
  const pending = pendingByGraph.get(graph)
  if (!pending || pending.flushing || pending.impact.changedNodeIds.size === 0) return
  const depends =
    followsFrameSize(graph, node) ||
    (placesChildren && graph.getChildren(node.id).some((child) => followsFrameSize(graph, child)))
  if (depends && editsReach(graph, pending.impact, node)) flushPendingLayout(graph)
}
