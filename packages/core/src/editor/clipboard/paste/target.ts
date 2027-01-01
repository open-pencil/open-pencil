import type { NodeType, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { getWorldMatrix } from '@open-pencil/scene-graph/coordinate'
import {
  canHoldMainComponents,
  createsComponentCycle,
  cycleSafeParent,
  isComponentOrSet,
  isInstanceLayerId,
  mainSafeParent,
  shownMainComponent
} from '@open-pencil/scene-graph/instances'
import Matrix from '@open-pencil/scene-graph/matrix'
import { CONTAINER_TYPES } from '@open-pencil/scene-graph/node-defaults'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { acceptingParent } from '#core/editor/components/slots'
import type { EditorContext } from '#core/editor/types'
import { canvasRootId } from '#core/editor/views'

/**
 * Where ordinary paste and file drops insert; replacement paste uses its target's parent.
 * Never the locked part of an instance, only its slots.
 */
export function resolvePasteTarget(ctx: Pick<EditorContext, 'graph' | 'state'>): string {
  return acceptingParent(ctx, pasteTargetCandidate(ctx))
}

function pasteTargetCandidate(ctx: Pick<EditorContext, 'graph' | 'state'>): string {
  if (ctx.state.enteredContainerId) return ctx.state.enteredContainerId
  const root = canvasRootId(ctx.graph, ctx.state)
  const ids = [...ctx.state.selectedIds]
  if (ids.length !== 1) return root
  const node = ctx.graph.getNode(ids[0])
  // A layer selected off the slide on the stage is hidden there, so the paste stays on the stage.
  const offStage =
    root !== ctx.state.currentPageId && node?.id !== root && !ctx.graph.isDescendant(ids[0], root)
  if (!node || offStage) return root
  if (CONTAINER_TYPES.has(node.type) && node.type !== 'CANVAS') return node.id
  return node.parentId ?? root
}

/**
 * Where a paste with nothing selected goes, as Figma pastes it: back into the frame or section
 * the layers were copied out of, while it still exists on this page and takes layers. Null for
 * top-level layers, layers from several places, or a parent that is gone.
 */
export function sourcePasteTarget(
  ctx: Pick<EditorContext, 'graph' | 'state'>,
  sourceIds: readonly (string | null)[]
): string | null {
  const [id, ...rest] = sourceIds
  if (!id || rest.some((other) => other !== id)) return null
  if (ctx.state.selectedIds.size > 0 || ctx.state.enteredContainerId) return null
  if (!ctx.graph.getNode(id) || ctx.graph.pageOf(id) !== ctx.state.currentPageId) return null
  // With a slide on the stage, layers go back only to a place on it, where they can be seen.
  const root = canvasRootId(ctx.graph, ctx.state)
  if (root !== ctx.state.currentPageId && id !== root && !ctx.graph.isDescendant(id, root)) {
    return null
  }
  return acceptingParent(ctx, id) === id ? id : null
}

/**
 * Where a paste goes before cycles are checked: a replaced layer's parent, the frame a paste with
 * nothing selected came from (`returningTo`), or the selection's paste target.
 */
export function requestedPasteTarget(
  ctx: Pick<EditorContext, 'graph' | 'state'>,
  sourceIds: readonly (string | null)[],
  replacedParentId: string | null,
  atCursor: boolean
): { requestedTarget: string; returningTo: string | null } {
  const returningTo = replacedParentId || atCursor ? null : sourcePasteTarget(ctx, sourceIds)
  return {
    requestedTarget: replacedParentId ?? returningTo ?? resolvePasteTarget(ctx),
    returningTo
  }
}

/** Layers whose components are not looked for: a set holds variants, an instance shows copies. */
const COMPONENT_BOUNDARIES: ReadonlySet<NodeType> = new Set(['COMPONENT_SET', 'INSTANCE'])

type PastedTree = SceneNode & { children?: PastedTree[] }

/** Each pasted component this document holds, by its id there, and the component it pastes as. */
export type LiveComponents = ReadonlyMap<string, string>

/**
 * The document's own components among the pasted layers, still in place: one deleted to the
 * internal page or copied from another document pastes as a new component. A copy an instance
 * shows stands for the main component it copies. Going inside an instance, those within a pasted
 * layer count too, as Figma desktop 126 pastes a frame holding one.
 */
export function livePastedComponents(
  graph: SceneGraph,
  trees: readonly PastedTree[],
  requestedTarget: string
): LiveComponents {
  const live = new Map<string, string>()
  const insideInstance = !canHoldMainComponents(graph, requestedTarget)
  const visit = (tree: PastedTree): void => {
    const main = isInstanceLayerId(tree.id)
      ? shownMainComponent(graph, tree)
      : graph.getNode(tree.id)
    if (tree.type === 'COMPONENT' && main?.type === 'COMPONENT') {
      const pageId = graph.pageOf(main.id)
      if (!pageId || !graph.getNode(pageId)?.internalOnly) {
        live.set(tree.id, main.id)
      }
    } else if (insideInstance && !COMPONENT_BOUNDARIES.has(tree.type)) {
      for (const child of tree.children ?? []) {
        visit(child)
      }
    }
  }
  for (const tree of trees) visit(tree)
  return live
}

/**
 * The set a live variant pasted onto itself, or into its own layers, goes into as a new variant:
 * Figma pastes a main component beside itself, and beside a variant is its set.
 */
function ownVariantSet(
  graph: SceneGraph,
  targetId: string,
  liveComponents: LiveComponents
): string | null {
  for (const id of liveComponents.values()) {
    if (targetId !== id && !graph.isDescendant(targetId, id)) continue
    const parentId = graph.getNode(id)?.parentId
    if (parentId && graph.getNode(parentId)?.type === 'COMPONENT_SET') return parentId
  }
  return null
}

/**
 * The document's components that pasted instances point at, with the live components that paste
 * as instances of themselves; other copied components are new ones.
 */
function pastedComponentIds(
  graph: SceneGraph,
  trees: readonly PastedTree[],
  liveComponents: LiveComponents = new Map()
): string[] {
  const copied = new Set<string>()
  const referenced = new Set<string>()
  const visit = (node: PastedTree) => {
    const live = liveComponents.get(node.id)
    if (live) {
      referenced.add(live)
      return
    }
    copied.add(node.id)
    if (node.type === 'INSTANCE' && node.componentId) referenced.add(node.componentId)
    for (const child of node.children ?? []) visit(child)
  }
  for (const tree of trees) visit(tree)
  return [...referenced].filter((id) => !copied.has(id) && graph.getNode(id)?.type === 'COMPONENT')
}

function bringsMainComponent(tree: PastedTree, liveComponents: LiveComponents): boolean {
  if (tree.type === 'INSTANCE') {
    return false
  }
  if (isComponentOrSet(tree)) {
    return !liveComponents.has(tree.id)
  }
  return (tree.children ?? []).some((child) => bringsMainComponent(child, liveComponents))
}

/**
 * Where a paste lands with no main component inside an instance: `requestedTarget`, or outside
 * the instance when a pasted layer is or holds a main component, as Figma desktop 126 pastes a
 * cut one.
 */
export function mainSafePasteTarget(
  graph: SceneGraph,
  requestedTarget: string,
  trees: readonly PastedTree[],
  liveComponents: LiveComponents
): string {
  return trees.some((tree) => bringsMainComponent(tree, liveComponents))
    ? mainSafeParent(graph, requestedTarget)
    : requestedTarget
}

/** Stacks layers pasted outside an instance right above the one that holds `requestedTarget`. */
export function stackAboveRequested(
  graph: SceneGraph,
  created: readonly string[],
  requestedTarget: string
): void {
  for (const id of created.toReversed()) {
    const parentId = graph.getNode(id)?.parentId
    const holder = graph.closest(requestedTarget, (node) => node.parentId === parentId)
    if (!parentId || !holder) {
      continue
    }
    const siblings = graph.getNode(parentId)?.childIds.filter((sibling) => sibling !== id) ?? []
    graph.insertChildAt(id, parentId, siblings.indexOf(holder.id) + 1)
  }
}

/**
 * Where a paste lands without a component containing itself: a live variant pasted onto itself
 * tries its own set first, a set target checks snapshot subtrees because variants are tree-copied
 * there, and climbing past a set re-checks live components as instances.
 */
export function cycleSafePasteTarget(
  graph: SceneGraph,
  requestedTarget: string,
  trees: readonly PastedTree[],
  liveComponents: LiveComponents
): string {
  const candidateTarget = ownVariantSet(graph, requestedTarget, liveComponents) ?? requestedTarget
  if (graph.getNode(candidateTarget)?.type !== 'COMPONENT_SET') {
    return cycleSafeParent(graph, candidateTarget, pastedComponentIds(graph, trees, liveComponents))
  }
  const copiedIds = pastedComponentIds(graph, trees)
  if (copiedIds.every((id) => !createsComponentCycle(graph, id, candidateTarget))) {
    return candidateTarget
  }
  const instanceIds = pastedComponentIds(graph, trees, liveComponents)
  const safe = graph.closest(
    candidateTarget,
    (node) =>
      node.id !== candidateTarget &&
      node.type !== 'COMPONENT_SET' &&
      instanceIds.every((id) => !createsComponentCycle(graph, id, node.id))
  )
  return safe?.id ?? candidateTarget
}

/** A canvas point in the coordinates of the layer pasted into, where its new children sit. */
export function parentLocalPoint(
  ctx: Pick<EditorContext, 'graph'>,
  parentId: string,
  x: number,
  y: number
): Vector {
  const parent = ctx.graph.getNode(parentId)
  if (!parent) return { x, y }
  const inverse = Matrix.invert(getWorldMatrix(parent, ctx.graph))
  return inverse ? Matrix.mapPoint(inverse, { x, y }) : { x, y }
}
