import type { SceneNode } from '@open-pencil/scene-graph'
import {
  instanceLayerId,
  instanceScope,
  overridePathKey,
  parseInstanceLayerId,
  parseOverridePathKey,
  type InstanceScope
} from '@open-pencil/scene-graph/instances'
import { remapInstanceOverrideState } from '@open-pencil/scene-graph/instances/overrides'

import type { ClipboardNodeTree } from '#core/editor/clipboard/snapshot'

import { clipboardLayers } from './dependencies'

export interface PastedTree {
  readonly root: ClipboardNodeTree
  readonly layers: ReadonlyMap<string, ClipboardNodeTree>
  readonly pastedIds: Map<string, string>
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
  return { root, layers, pastedIds: new Map() }
}

export function treeKeepingIds(
  root: ClipboardNodeTree,
  stillExists: (id: string) => boolean
): PastedTree {
  const layers = [...pastedTree(root).layers].filter(([id]) => stillExists(id))
  return { root, layers: new Map(layers), pastedIds: new Map(layers.map(([id]) => [id, id])) }
}

export function copiedInstance(instance: ClipboardNodeTree): CopiedInstance {
  return { instance, copied: instanceScope(instance) }
}

/** Resolves a reference in its own tree, then in the first of `treesByPriority` that holds it. */
export function createPastedReferences(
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

  function followCopyPath(
    { instance, copied }: CopiedInstance,
    home: PastedTree,
    path: readonly string[]
  ) {
    let holder = home
    let componentId = instance.componentId
    let componentHome = home
    const pastedPath = path.map((segment, index) => {
      const shown = componentId ? treeHolding(componentId, componentHome) : undefined
      const tree = [shown, holder].find((candidate) => candidate?.layers.has(segment))
      const layer = (tree ?? treeByLayer.get(segment))?.layers.get(segment)
      const copyId = instanceLayerId(copied.owner, [...copied.prefix, ...path.slice(0, index + 1)])
      holder = tree ?? home
      componentId = home.layers.get(copyId)?.componentId ?? layer?.componentId ?? null
      componentHome = layer?.componentId === componentId ? holder : home
      return pastedId(segment, holder)
    })
    return { path: pastedPath, componentHome }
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
          variable: (variableId) => variableId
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
  ): Pick<SceneNode, 'componentId' | 'instanceOverrides'> {
    const address = parseInstanceLayerId(source.id)
    const componentHome =
      source.componentId && address && scope?.copied.owner === address.owner
        ? followCopyPath(scope, home, address.path.slice(scope.copied.prefix.length)).componentHome
        : home
    return {
      componentId: source.componentId && pastedId(source.componentId, componentHome),
      instanceOverrides: pastedOverrides(source, home)
    }
  }

  return { pastedCopyPath, pastedReferences }
}
