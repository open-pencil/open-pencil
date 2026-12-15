import { isEmptyObject } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { bindingOverrideFields } from '@open-pencil/scene-graph/instances'
import {
  hasInstanceOverride,
  setInstanceOverride
} from '@open-pencil/scene-graph/instances/overrides'
import {
  relativeBasisSize,
  relativeSizeField,
  relativeSizeOf,
  relativeSizeUpdates,
  resolveRelativeSize,
  type LayoutSizingAxis
} from '@open-pencil/scene-graph/layout'
import {
  collectResizeDescendants,
  computeConstrainedResizeChanges,
  resizedGeometryChanges
} from '@open-pencil/scene-graph/resize'

import { designJSXPropertyNames } from '../definitions'
import { applySizeOverrides } from '../overrides'

/**
 * An `<Icon>` or inline `<svg>`'s props with each share of its parent or viewport as the pixels
 * it gives now, so the artwork is fitted to the box it takes, and the shares the layer keeps.
 */
export function resolvedArtworkShares(
  graph: SceneGraph,
  props: Record<string, unknown>,
  parentId: string
): { props: Record<string, unknown>; shares: Partial<SceneNode> } {
  // Read as the layer's own overrides read them: the first size name set, valid coordinates.
  const read: Partial<SceneNode> = {}
  applySizeOverrides(props, read, graph.getNode(parentId)?.layoutMode ?? 'NONE')
  const placement = { parentId, layoutPositioning: read.layoutPositioning ?? 'AUTO' }
  const sized = { ...props }
  const shares: Partial<SceneNode> = {}
  const sides = [
    ['HORIZONTAL', 'w', 'relativeWidth'],
    ['VERTICAL', 'h', 'relativeHeight']
  ] as const
  for (const [axis, prop, field] of sides) {
    const share = read[field]
    const basis = share && relativeBasisSize(graph, placement, axis, share.basis)
    if (!share || basis === undefined || basis === null) continue
    for (const key of designJSXPropertyNames(prop)) sized[key] = undefined
    sized[prop] = resolveRelativeSize(share, basis)
    shares[field] = share
  }
  return { props: sized, shares }
}

/**
 * Whether an instance set its share on `axis` itself, as an override, rather than taking its
 * component's, which keeps following the component.
 */
function ownsShare(node: SceneNode, axis: LayoutSizingAxis): boolean {
  return (
    node.type === 'INSTANCE' &&
    hasInstanceOverride(node.instanceOverrides, node.id, node.id, relativeSizeField(axis))
  )
}

/**
 * A layer just made with a relative size takes it now; layout keeps it as its basis resizes. The
 * axis stops hugging, as an instance's might, and what is inside, such as an icon's artwork,
 * follows its constraints and scales its own paths as a resize does. An instance that set its share
 * itself records the size and sizing it takes as overrides, as a typed size does, so syncing its
 * component keeps them.
 */
export function sizedToShares(graph: SceneGraph, node: SceneNode): SceneNode {
  const updates: Partial<SceneNode> = {}
  const own: Partial<SceneNode> = {}
  let ownBindings: string[] = []
  for (const axis of ['HORIZONTAL', 'VERTICAL'] as const) {
    const share = relativeSizeOf(node, axis)
    if (!share) continue
    // Each side builds on the other's updates, so the second keeps the binding the first removed.
    const current = { ...node, ...updates }
    const sized = relativeSizeUpdates(graph, current, axis, share)
    Object.assign(updates, sized)
    if (!ownsShare(node, axis)) continue
    Object.assign(own, sized)
    ownBindings = [...ownBindings, ...bindingOverrideFields(current, sized)]
  }
  if (isEmptyObject(updates)) return node
  const before = { width: node.width, height: node.height }
  const inside = collectResizeDescendants(graph, node.id)
  graph.updateNode(node.id, updates)
  if (!isEmptyObject(own)) {
    const overrides = node.instanceOverrides
    for (const [field, value] of Object.entries(own))
      setInstanceOverride(overrides, node.id, node.id, field, value)
    for (const field of ownBindings) setInstanceOverride(overrides, node.id, node.id, field)
    graph.updateNode(node.id, { instanceOverrides: overrides })
  }
  const sized = graph.getNode(node.id) ?? node
  const geometry = resizedGeometryChanges(sized, before, sized.width, sized.height)
  if (!isEmptyObject(geometry)) graph.updateNode(node.id, geometry)
  if (inside) {
    const after = { width: sized.width, height: sized.height }
    for (const [id, change] of computeConstrainedResizeChanges(
      graph,
      node.id,
      before,
      after,
      inside
    ))
      graph.updateNode(id, change)
  }
  return graph.getNode(node.id) ?? node
}
