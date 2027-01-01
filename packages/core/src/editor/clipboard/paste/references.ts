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
  type InstanceScope
} from '@open-pencil/scene-graph/instances'
import { remapInstanceOverrideState } from '@open-pencil/scene-graph/instances/overrides'
import { mapInteractionReferences } from '@open-pencil/scene-graph/interactions'

import type { ClipboardNodeTree } from '#core/editor/clipboard/snapshot'

import { clipboardLayers } from './dependencies'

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

export function pastedTree(root: ClipboardNodeTree): PastedTree {
  const layers = new Map(clipboardLayers(root).map((layer) => [layer.id, layer]))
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

/** Resolves a reference in its own tree, then in the first of `treesByPriority` that holds it. */
export function createPastedReferences(
  graph: SceneGraph,
  treesByPriority: readonly PastedTree[],
  swapProperty: (propertyId: string) => boolean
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
  const pastedId = (id: string, home: PastedTree) => treeHolding(id, home)?.pastedIds.get(id) ?? id

  const shownLayers = new Map<string, string>()

  function recordPastedInstance(component: ClipboardNodeTree, instance: SceneNode): void {
    shownLayers.set(component.id, instance.id)
    for (const layer of (component.children ?? []).flatMap(clipboardLayers)) {
      const shown = copyLayerId(graph, instanceScope(instance), layer)
      if (graph.getNode(shown)) {
        shownLayers.set(layer.id, shown)
      }
    }
  }

  function pastedEnd(end: ConnectorEndpoint | null, home: PastedTree): ConnectorEndpoint | null {
    if (!end?.nodeId) {
      return end
    }
    const shown = home.layers.has(end.nodeId) ? undefined : shownLayers.get(end.nodeId)
    return shown ? endOnCopy(graph, end, shown) : { ...end, nodeId: pastedId(end.nodeId, home) }
  }

  /** The layer an interaction goes to now, as a connector's end does. */
  function pastedTarget(id: string, home: PastedTree): string {
    const shown = home.layers.has(id) ? undefined : shownLayers.get(id)
    return shown ?? pastedId(id, home)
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

  function pastedOverrides(
    source: ClipboardNodeTree,
    home: PastedTree
  ): SceneNode['instanceOverrides'] {
    const scope = copiedInstance(source)
    const pastedFields = (fields: ReadonlyMap<string, unknown>) =>
      remapInstanceOverrideState(
        { self: new Map(fields), layers: new Map() },
        {
          node: (id) => pastedId(id, home),
          swapProperty,
          variable: (variableId) => variableId,
          target: (id) => pastedTarget(id, home)
        }
      ).self
    const layers = [...source.instanceOverrides.layers].map(([key, fields]) => {
      const { path } = followCopyPath(scope, home, parseOverridePathKey(key))
      return [overridePathKey(path), pastedFields(fields)] as const
    })
    return { self: pastedFields(source.instanceOverrides.self), layers: new Map(layers) }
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
    const { componentHome, definitionHome } =
      namesOtherLayers && isCopy
        ? followCopyPath(scope, home, address.path.slice(scope.copied.prefix.length))
        : { componentHome: home, definitionHome: home }
    return {
      componentId: source.componentId && pastedId(source.componentId, componentHome),
      componentPropertyReferences: copiedReferences(source.componentPropertyReferences, (id) =>
        pastedId(id, home)
      ),
      ...pastedEnds(source, definitionHome),
      interactions: pastedInteractions(source, definitionHome),
      instanceOverrides: pastedOverrides(source, home)
    }
  }

  return { pastedCopyPath, pastedReferences, recordPastedInstance }
}
