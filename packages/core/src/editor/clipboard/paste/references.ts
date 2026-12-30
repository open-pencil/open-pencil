import type { ConnectorEndpoint, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { endOnCopy } from '@open-pencil/scene-graph/connectors'
import {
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
  const treeHolding = (id: string, home: PastedTree) =>
    home.layers.has(id) ? home : treeByLayer.get(id)
  const pastedId = (id: string, home?: PastedTree) =>
    (home ? treeHolding(id, home) : treeByLayer.get(id))?.pastedIds.get(id) ?? currentId(id)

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

  function followCopyPath(
    { instance, copied }: CopiedInstance,
    home: PastedTree,
    path: readonly string[]
  ) {
    let holder = home
    let componentId = instance.componentId
    let componentHome = home
    let definitionHome: PastedTree | undefined
    const pastedPath = path.map((segment, index) => {
      const shown = componentId ? treeHolding(componentId, componentHome) : undefined
      const tree = [shown, holder].find((candidate) => candidate?.layers.has(segment))
      const layer = (tree ?? treeByLayer.get(segment))?.layers.get(segment)
      const copyId = instanceLayerId(copied.owner, [...copied.prefix, ...path.slice(0, index + 1)])
      holder = tree ?? home
      definitionHome = treeHolding(segment, holder)
      componentId = home.layers.get(copyId)?.componentId ?? layer?.componentId ?? null
      componentHome = layer?.componentId === componentId ? holder : home
      return pastedId(segment, holder)
    })
    return { path: pastedPath, componentHome, definitionHome }
  }

  function pastedCopyPath(scope: PasteScope, home: PastedTree, path: readonly string[]): string[] {
    return followCopyPath(scope, home, path.slice(scope.copied.prefix.length)).path
  }

  function pastedState(
    { self, layers }: InstanceOverrideState,
    home: PastedTree | undefined,
    pastedPath: (path: OverridePath) => OverridePath,
    target: (id: string) => string
  ): InstanceOverrideState {
    const pastedFields = (fields: ReadonlyMap<string, unknown>) =>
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
      const path = pastedPath(parseOverridePathKey(key))
      return [overridePathKey(path), pastedFields(fields)] as const
    })
    return { self: pastedFields(self), layers: new Map(pastedLayers) }
  }

  function pastedOverrides(source: ClipboardNodeTree, home: PastedTree): InstanceOverrideState {
    const scope = copiedInstance(source)
    return pastedState(
      source.instanceOverrides,
      home,
      (path) => followCopyPath(scope, home, path).path,
      (id) => pastedTarget(id, home)
    )
  }

  /**
   * The path in an instance of a component that stays in the document: its layers do too, up to
   * an instance swapped to a component the paste makes anew.
   */
  function pastedShownPath(
    overrides: InstanceOverrideState,
    path: OverridePath,
    home?: PastedTree
  ): OverridePath {
    let isInPastedComponent = false
    return path.map((segment, index) => {
      const swapped = getInstanceOverride(overrides, path.slice(0, index), 'componentId')
      if (typeof swapped === 'string') {
        isInPastedComponent = pastedId(swapped, home) !== swapped
      }
      return isInPastedComponent ? pastedId(segment, home) : segment
    })
  }

  /**
   * What an instance of `componentId` pasted for the component's copy overrides, by the layers of
   * its component. An interaction with one of those goes to the instance's own copy of it.
   */
  function pastedShownOverrides(
    overrides: InstanceOverrideState,
    componentId: string,
    home?: PastedTree
  ): InstanceOverrideState {
    const isOwn = (id: string) => graph.isWithin(id, componentId)
    return pastedState(
      overrides,
      home,
      (path) => pastedShownPath(overrides, path, home),
      (id) => (isOwn(id) ? id : pastedTarget(id, home))
    )
  }

  function pastedReferences(
    source: ClipboardNodeTree,
    home: PastedTree,
    scope: PasteScope | null
  ): Pick<
    SceneNode,
    'componentId' | 'instanceOverrides' | 'interactions' | 'connectorStart' | 'connectorEnd'
  > {
    const address = parseInstanceLayerId(source.id)
    const namesOtherLayers =
      source.componentId !== null || source.type === 'CONNECTOR' || source.interactions.length > 0
    const isCopy = address && scope?.copied.owner === address.owner
    const { componentHome, definitionHome } =
      namesOtherLayers && isCopy
        ? followCopyPath(scope, home, address.path.slice(scope.copied.prefix.length))
        : { componentHome: home, definitionHome: home }
    return {
      componentId: source.componentId && pastedId(source.componentId, componentHome),
      ...pastedEnds(source, definitionHome),
      interactions: pastedInteractions(source, definitionHome),
      instanceOverrides: pastedOverrides(source, home)
    }
  }

  return { pastedCopyPath, pastedReferences, pastedShownOverrides, recordPastedInstance }
}
