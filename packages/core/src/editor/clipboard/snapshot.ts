import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { resolvedEnds } from '@open-pencil/scene-graph/connectors'
import { copyImages } from '@open-pencil/scene-graph/images'
import {
  adoptedMissingComponent,
  ownOverrides,
  parseInstanceLayerId,
  shownCopyOverrides,
  shownMainComponent
} from '@open-pencil/scene-graph/instances'
import type { InstanceOverrideState } from '@open-pencil/scene-graph/instances/overrides'
import { resolvedInteractions } from '@open-pencil/scene-graph/interactions'
import { layerDependencies } from '@open-pencil/scene-graph/transfer'
import {
  captureAppliedBoundPaints,
  type AppliedBoundPaints
} from '@open-pencil/scene-graph/variables'

import { clipboardPlacement, type ClipboardPlacement } from './placement'
import { captureClipboardVariables, type ClipboardVariables } from './variables'

export type ClipboardNodeTree = SceneNode & { children?: ClipboardNodeTree[] }

/** A clipboard tree's layers, the root first. */
export function clipboardLayers(tree: ClipboardNodeTree): ClipboardNodeTree[] {
  return [tree, ...(tree.children ?? []).flatMap(clipboardLayers)]
}

export interface ClipboardSnapshot {
  sourceRootId: string
  componentDependencies: ClipboardNodeTree[]
  styleDefinitions: SceneNode[]
  variableDependencies: ClipboardVariables
  nodes: ClipboardNodeTree[]
  /**
   * What an instance overrides to show each component's copy taken out of its instance as it was,
   * by the copy's id: in its own document a paste makes one an instance of the main component.
   */
  shownCopies: ReadonlyMap<string, InstanceOverrideState>
  /** Where the copied layers sat on the canvas when they were copied. */
  placement: ClipboardPlacement
  images: Map<string, Uint8Array>
  /** The colors the copied layers' bound paints were last given, so a paste counts from those. */
  appliedBoundPaints: AppliedBoundPaints
  /** Written by Copy properties: Paste skips it and Paste properties reads it, as in Figma. */
  properties?: boolean
}

export function captureClipboardSnapshot(
  graph: SceneGraph,
  selectedNodes: SceneNode[]
): ClipboardSnapshot {
  const selectedIds = new Set(selectedNodes.map((node) => node.id))
  const roots = selectedNodes.filter((node) => !node.parentId || !selectedIds.has(node.parentId))
  const capturedNodes: SceneNode[] = []
  const shownCopies = new Map<string, InstanceOverrideState>()
  /**
   * `owners` are the instances whose copies the captured tree holds with them. A copy of a nested
   * instance taken without its owner pastes as an instance of its own, so it carries what its
   * owner overrides inside it, as cloning it out does.
   */
  function capture(node: SceneNode, owners: ReadonlySet<string>): ClipboardNodeTree {
    capturedNodes.push(node)
    const address = parseInstanceLayerId(node.id)
    const owner =
      node.type === 'INSTANCE' && address && !owners.has(address.owner)
        ? graph.getNode(address.owner)
        : undefined
    const main = address && !owners.has(address.owner) ? shownMainComponent(graph, node) : undefined
    if (main) shownCopies.set(node.id, structuredClone(shownCopyOverrides(graph, node, main)))
    const inside = new Set(owners).add(node.id)
    if (owner && address) inside.add(owner.id)
    const tree: ClipboardNodeTree = {
      ...structuredClone(node),
      children: graph.getChildren(node.id).map((child) => capture(child, inside))
    }
    // A connector taken without its instance follows the layers it followed there.
    if (node.type === 'CONNECTOR' && address && !owners.has(address.owner))
      Object.assign(tree, structuredClone(resolvedEnds(graph, node)))
    // So does what a layer taken without its instance goes to in a prototype.
    if (node.interactions.length > 0 && address && !owners.has(address.owner))
      tree.interactions = resolvedInteractions(graph, node)
    if (owner && address) {
      tree.source = structuredClone(adoptedMissingComponent(graph, node)) ?? tree.source
      tree.instanceOverrides = ownOverrides(
        graph,
        { node, prefix: address.path },
        owner.instanceOverrides
      )
    }
    return tree
  }
  const nodes = roots.map((root) => capture(root, new Set()))
  const componentDependencies = new Map<string, ClipboardNodeTree>()
  function captureComponent(id: string) {
    if (componentDependencies.has(id) || selectedIds.has(id)) return
    const component = graph.getNode(id)
    if (!component || (component.type !== 'COMPONENT' && component.type !== 'COMPONENT_SET')) return
    const tree = capture(component, new Set())
    componentDependencies.set(id, tree)
    visitReferences(tree)
  }
  function visitReferences(node: ClipboardNodeTree) {
    if (node.componentId) captureComponent(node.componentId)
    for (const child of node.children ?? []) visitReferences(child)
  }
  for (const node of nodes) visitReferences(node)
  const dependencies = layerDependencies(graph, capturedNodes)
  const images = new Map<string, Uint8Array>()
  copyImages(graph.images, images, dependencies.images)
  return {
    sourceRootId: graph.rootId,
    componentDependencies: [...componentDependencies.values()],
    styleDefinitions: dependencies.styles.map((style) => structuredClone(style)),
    variableDependencies: captureClipboardVariables(graph, dependencies),
    nodes,
    shownCopies,
    placement: clipboardPlacement(graph, roots),
    images,
    appliedBoundPaints: captureAppliedBoundPaints(
      graph,
      capturedNodes.map((node) => node.id)
    )
  }
}
