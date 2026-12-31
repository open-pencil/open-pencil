import type { ConnectorEndpoint, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { endOnCopy } from '@open-pencil/scene-graph/connectors'
import {
  copiedReferences,
  copyLayerId,
  instanceLayerId,
  instanceScope,
  overridePathKey,
  parseInstanceLayerId,
  parseOverridePathKey,
  type CurrentId,
  type InstanceScope
} from '@open-pencil/scene-graph/instances'
import {
  getInstanceOverride,
  remapInstanceOverrideState,
  type InstanceOverrideState,
  type OverridePath
} from '@open-pencil/scene-graph/instances/overrides'
import { mapInteractionReferences } from '@open-pencil/scene-graph/interactions'

import { clipboardLayers, type ClipboardNodeTree } from '#core/editor/clipboard/snapshot'

export interface PastedTree {
  readonly root: ClipboardNodeTree
  readonly layers: ReadonlyMap<string, ClipboardNodeTree>
  readonly pastedIds: Map<string, string>
  readonly staysInDocument: boolean
}

interface CopiedInstance {
  readonly instance: ClipboardNodeTree
  readonly copied: InstanceScope
}

export interface PasteScope extends CopiedInstance {
  readonly pastedOwner: string
}

/**
 * A component on the way to a layer: `isPasted` when the paste makes it anew, with layers of new
 * ids, and not when it stays in the document. `home` is the tree its id is looked up in first.
 */
interface ShownComponent {
  readonly id: string | null
  readonly isPasted: boolean
  readonly home?: PastedTree
}

/** What a copied instance shows, by its overrides and its layers as they were copied. */
interface CopiedContents {
  readonly component: ShownComponent
  readonly overrides: InstanceOverrideState
  readonly copyAt: (path: OverridePath) => ClipboardNodeTree | undefined
}

/** A path in a copied instance as the pasted one has it. */
interface FollowedPath {
  readonly path: string[]
  /** The component the layer at its end shows, if that is an instance. */
  readonly component: ShownComponent
  /** The pasted tree that defines the layer at its end; none when that stays in the document. */
  readonly definitionHome: PastedTree | undefined
  /** The layer an interaction of the layer at its end goes to. */
  readonly target: (named: string) => string
}

/** The component the outermost of these overrides swaps the instance at the end of `path` to. */
function swapAt(
  swappers: ReadonlyArray<{ overrides: InstanceOverrideState; depth: number; isPasted: boolean }>,
  path: OverridePath
): { id: string; isPasted: boolean } | undefined {
  for (const { overrides, depth, isPasted } of swappers) {
    const id = getInstanceOverride(overrides, path.slice(depth), 'componentId')
    if (typeof id === 'string') {
      return { id, isPasted }
    }
  }
  return undefined
}

function layersOutside(
  tree: ClipboardNodeTree,
  isLeftOut: (layer: ClipboardNodeTree) => boolean
): ClipboardNodeTree[] {
  if (isLeftOut(tree)) {
    return []
  }
  return [tree, ...(tree.children ?? []).flatMap((child) => layersOutside(child, isLeftOut))]
}

/** `isLive` marks components inside `root` that stay in the document and paste as instances. */
export function pastedTree(
  root: ClipboardNodeTree,
  isLive: (layer: ClipboardNodeTree) => boolean = () => false
): PastedTree {
  const layers = new Map(layersOutside(root, isLive).map((layer) => [layer.id, layer]))
  return { root, layers, pastedIds: new Map(), staysInDocument: false }
}

export function treeKeepingIds(
  root: ClipboardNodeTree,
  stillExists: (id: string) => boolean
): PastedTree {
  const layers = [...pastedTree(root).layers].filter(([id]) => stillExists(id))
  return {
    root,
    layers: new Map(layers),
    pastedIds: new Map(layers.map(([id]) => [id, id])),
    staysInDocument: true
  }
}

function isWithinCopied({ layers }: PastedTree, id: string, ancestorId: string): boolean {
  let layer = layers.get(id)
  while (layer && layer.id !== ancestorId) {
    layer = layers.get(layer.parentId ?? '')
  }
  return layer !== undefined
}

export function copiedInstance(instance: ClipboardNodeTree): CopiedInstance {
  return { instance, copied: instanceScope(instance) }
}

/**
 * The layer of `instance`, pasted for the copied component `root`, that shows `layer` of it. A
 * component an instance shows names its layers from that instance, beside its own id.
 */
function pastedInstanceLayerId(
  graph: SceneGraph,
  instance: SceneNode,
  root: ClipboardNodeTree,
  layer: ClipboardNodeTree
): string {
  const scope = instanceScope(instance)
  const rootAddress = parseInstanceLayerId(root.id)
  const layerAddress = parseInstanceLayerId(layer.id)
  if (rootAddress && layerAddress) {
    const pathInComponent = layerAddress.path.slice(rootAddress.path.length - 1)
    return instanceLayerId(scope.owner, [...scope.prefix, ...pathInComponent])
  }
  return copyLayerId(graph, scope, layer)
}

/**
 * Resolves a reference in its own tree, then in the first of `treesByPriority` that holds it, then
 * in the document, where `currentId` gives the id a layer has since it was copied.
 */
export function createPastedReferences(
  graph: SceneGraph,
  treesByPriority: readonly PastedTree[],
  swapProperty: (propertyId: string) => boolean,
  currentId: CurrentId
) {
  const treeByLayer = new Map<string, PastedTree>()
  for (const tree of treesByPriority) {
    for (const id of tree.layers.keys()) {
      if (!treeByLayer.has(id)) {
        treeByLayer.set(id, tree)
      }
    }
  }
  const treeHolding = (id: string, home?: PastedTree) =>
    home?.layers.has(id) ? home : treeByLayer.get(id)
  const pastedId = (id: string, home?: PastedTree) =>
    treeHolding(id, home)?.pastedIds.get(id) ?? currentId(id)

  const shownLayers = new Map<string, { id: string; copiedScale: number }>()

  function recordPastedInstance(component: ClipboardNodeTree, instance: SceneNode): void {
    shownLayers.set(component.id, { id: instance.id, copiedScale: component.componentScale })
    for (const layer of (component.children ?? []).flatMap(clipboardLayers)) {
      const id = pastedInstanceLayerId(graph, instance, component, layer)
      if (graph.getNode(id)) {
        shownLayers.set(layer.id, { id, copiedScale: layer.componentScale })
      }
    }
  }

  function pastedEnd(end: ConnectorEndpoint | null, home: PastedTree): ConnectorEndpoint | null {
    if (!end?.nodeId) {
      return end
    }
    const shown = home.layers.has(end.nodeId) ? undefined : shownLayers.get(end.nodeId)
    return shown
      ? endOnCopy(graph, end, shown.id, shown.copiedScale)
      : { ...end, nodeId: pastedId(end.nodeId, home) }
  }

  /** The layer an interaction goes to now, as a connector's end does. */
  function pastedTarget(id: string, home?: PastedTree): string {
    const shown = home?.layers.has(id) ? undefined : shownLayers.get(id)
    return shown?.id ?? pastedId(id, home)
  }

  function pastedInteractions(
    { interactions }: ClipboardNodeTree,
    definitionHome: PastedTree | undefined
  ): SceneNode['interactions'] {
    if (!definitionHome || definitionHome.staysInDocument) {
      return interactions
    }
    return mapInteractionReferences(interactions, {
      target: (id) => pastedTarget(id, definitionHome)
    })
  }

  function pastedEnds(
    source: ClipboardNodeTree,
    definitionHome: PastedTree | undefined
  ): Pick<SceneNode, 'connectorStart' | 'connectorEnd'> {
    const { connectorStart, connectorEnd } = source
    if (!definitionHome || definitionHome.staysInDocument) {
      return { connectorStart, connectorEnd }
    }
    return {
      connectorStart: pastedEnd(connectorStart, definitionHome),
      connectorEnd: pastedEnd(connectorEnd, definitionHome)
    }
  }

  function staysInDocument(componentId: string, home?: PastedTree): boolean {
    return (
      treeHolding(componentId, home)?.staysInDocument ??
      graph.getNode(componentId)?.type === 'COMPONENT'
    )
  }

  function targetInComponent(
    { id, isPasted, home }: ShownComponent,
    named: string
  ): string | undefined {
    if (!id) {
      return undefined
    }
    if (!isPasted) {
      return graph.isWithin(named, id) ? named : undefined
    }
    const tree = treeHolding(id, home)
    return tree && isWithinCopied(tree, named, id) ? pastedId(named, tree) : undefined
  }

  /** The layer `segment` of a component, and the pasted tree it is in when that is known. */
  function definedIn(
    { id, isPasted, home }: ShownComponent,
    holder: PastedTree | undefined,
    segment: string
  ): { layer: SceneNode | undefined; tree?: PastedTree } {
    if (!isPasted) {
      return { layer: graph.getNode(segment) }
    }
    const shown = id ? treeHolding(id, home) : undefined
    const tree = [shown, holder].find((candidate) => candidate?.layers.has(segment))
    return { layer: (tree ?? treeByLayer.get(segment))?.layers.get(segment), tree }
  }

  /**
   * Follows a path through the instances nested in a copied one. A component that stays in the
   * document keeps showing what it does there, even where the paste also makes a copy of that;
   * only what a pasted layer or override names is pasted.
   */
  function followPath(
    { component: outermost, overrides, copyAt }: CopiedContents,
    home: PastedTree | undefined,
    path: OverridePath
  ): FollowedPath {
    const swappers = [{ overrides, depth: 0, isPasted: true }]
    const around: ShownComponent[] = []
    let component = outermost
    let holder = home
    let definitionHome = home
    const followed = path.map((segment, index) => {
      const { isPasted } = component
      around.push(component)
      const { layer, tree } = definedIn(component, holder, segment)
      holder = tree ?? home
      definitionHome = isPasted ? treeHolding(segment, holder) : undefined

      const reached = path.slice(0, index + 1)
      const shownByComponent = layer ?? (isPasted ? undefined : copyAt(reached))
      const inherited = shownByComponent?.componentId ?? null
      const swap = swapAt(swappers, reached)
      const id = swap?.id ?? copyAt(reached)?.componentId ?? inherited
      const isNamedByPasted = swap?.isPasted ?? (isPasted || id !== inherited)
      const nextHome = id === inherited ? holder : home
      component = {
        id,
        isPasted: isNamedByPasted && !(id && staysInDocument(id, nextHome)),
        home: nextHome
      }
      if (layer) {
        swappers.push({ overrides: layer.instanceOverrides, depth: index + 1, isPasted })
      }
      return isPasted ? pastedId(segment, holder) : currentId(segment)
    })
    const innermostFirst = [...around, component].toReversed()
    const target = (named: string) => {
      const owned = innermostFirst.map((shown) => targetInComponent(shown, named))
      return owned.find((id) => id !== undefined) ?? pastedTarget(named, home)
    }
    return { path: followed, component, definitionHome, target }
  }

  function copiedContents({ instance, copied }: CopiedInstance, home: PastedTree): CopiedContents {
    const { componentId: id, instanceOverrides } = instance
    return {
      component: { id, isPasted: !(id && staysInDocument(id, home)), home },
      overrides: instanceOverrides,
      copyAt: (path) => home.layers.get(instanceLayerId(copied.owner, [...copied.prefix, ...path]))
    }
  }

  function followCopyPath(scope: PasteScope, home: PastedTree, path: readonly string[]) {
    return followPath(copiedContents(scope, home), home, path.slice(scope.copied.prefix.length))
  }

  function pastedCopyPath(scope: PasteScope, home: PastedTree, path: readonly string[]): string[] {
    return followCopyPath(scope, home, path).path
  }

  function pastedState(
    { self, layers }: InstanceOverrideState,
    home: PastedTree | undefined,
    follow: (path: OverridePath) => Pick<FollowedPath, 'path' | 'target'>
  ): InstanceOverrideState {
    const pastedFields = (fields: ReadonlyMap<string, unknown>, target: FollowedPath['target']) =>
      remapInstanceOverrideState(
        { self: new Map(fields), layers: new Map() },
        {
          node: (id) => pastedId(id, home),
          swapProperty,
          variable: (variableId) => variableId,
          target
        }
      ).self
    const pastedLayers = [...layers].map(([key, fields]) => {
      const { path, target } = follow(parseOverridePathKey(key))
      return [overridePathKey(path), pastedFields(fields, target)] as const
    })
    return { self: pastedFields(self, follow([]).target), layers: new Map(pastedLayers) }
  }

  function pastedOverrides(source: ClipboardNodeTree, home: PastedTree): InstanceOverrideState {
    const contents = copiedContents(copiedInstance(source), home)
    return pastedState(source.instanceOverrides, home, (path) => followPath(contents, home, path))
  }

  /**
   * What an instance of `componentId`, which stays in the document, overrides when it is pasted
   * for `source`, a component's copy an instance showed.
   */
  function pastedShownOverrides(
    source: ClipboardNodeTree,
    overrides: InstanceOverrideState,
    componentId: string,
    home?: PastedTree
  ): InstanceOverrideState {
    const { owner, prefix } = instanceScope(source)
    const copies = new Map(clipboardLayers(source).map((layer) => [layer.id, layer]))
    const contents: CopiedContents = {
      component: { id: componentId, isPasted: false },
      overrides,
      copyAt: (path) => copies.get(instanceLayerId(owner, [...prefix.slice(0, -1), ...path]))
    }
    return pastedState(overrides, home, (path) => followPath(contents, home, path))
  }

  function pastedReferences(
    source: ClipboardNodeTree,
    home: PastedTree,
    scope: PasteScope | null
  ): Pick<
    SceneNode,
    | 'componentId'
    | 'componentPropertyReferences'
    | 'instanceOverrides'
    | 'interactions'
    | 'connectorStart'
    | 'connectorEnd'
  > {
    const address = parseInstanceLayerId(source.id)
    const namesOtherLayers =
      source.componentId !== null || source.type === 'CONNECTOR' || source.interactions.length > 0
    const isCopy = address && scope?.copied.owner === address.owner
    const { component, definitionHome } =
      namesOtherLayers && isCopy
        ? followCopyPath(scope, home, address.path)
        : { component: { isPasted: true, home }, definitionHome: home }
    const componentNow = (id: string) =>
      component.isPasted ? pastedId(id, component.home) : currentId(id)
    return {
      componentId: source.componentId && componentNow(source.componentId),
      componentPropertyReferences: copiedReferences(source.componentPropertyReferences, (id) =>
        pastedId(id, home)
      ),
      ...pastedEnds(source, definitionHome),
      interactions: pastedInteractions(source, definitionHome),
      instanceOverrides: pastedOverrides(source, home)
    }
  }

  return { pastedCopyPath, pastedReferences, pastedShownOverrides, recordPastedInstance }
}
