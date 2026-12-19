// How an instance's copies follow the component's layers when its structure changes.
import type { SceneGraph } from '../graph'
import type { SceneNode } from '../types'
import { DEFAULT_HISTORY_LIMIT } from '../undo'
import type { CopyScope } from './build'
import {
  instanceLayerId,
  overridePathKey,
  parseInstanceLayerId,
  parseOverridePathKey,
  pathStartsWith
} from './layer-ids'
import type { InstanceOverrideField } from './overrides'

/**
 * One sync of an instance's copies: the copies it placed, and the ones it found where their
 * layers no longer are. A copy is named by the layer it copies, so a layer moved inside the
 * component keeps its copy and the copy's overrides, as Figma moves them; a copy whose layer
 * left or was deleted goes once the sync has placed every copy it keeps.
 */
export interface InstanceSyncContext extends CopyScope {
  matched: Set<string>
  leftovers: Set<string>
}

export function createInstanceSyncContext(scope: CopyScope): InstanceSyncContext {
  return { ...scope, matched: new Set(), leftovers: new Set() }
}

/** The copies one sync of a component's instances removed, by owner and copy. */
export interface CopyRemovals {
  keys: Array<[ownerId: string, copyId: string]>
}

type OverrideFields = Map<InstanceOverrideField, unknown>

/** A copy the sync removed, kept so the layer coming back, as on undo, brings it back as it was. */
interface RemovedCopy {
  /** The copy and everything in it, parents first. */
  nodes: SceneNode[]
  /** What the owner overrode on them, by path key. */
  overrides: Map<string, OverrideFields>
  removals: CopyRemovals
}

interface RemovedCopyStore {
  /** Removed copies by owner, then by copy id. */
  byOwner: Map<string, Map<string, RemovedCopy>>
  /** Syncs that removed copies, oldest first. */
  removals: CopyRemovals[]
}

const removedCopies = new WeakMap<SceneGraph, RemovedCopyStore>()

function removedCopyStore(graph: SceneGraph): RemovedCopyStore {
  let store = removedCopies.get(graph)
  if (!store) {
    store = { byOwner: new Map(), removals: [] }
    removedCopies.set(graph, store)
  }
  return store
}

/**
 * Keeps one edit's removed copies restorable. Only as many edits as undo keeps are kept, so
 * copies no undo can bring back are forgotten, oldest first.
 */
function keepCopyRemovals(graph: SceneGraph, removals: CopyRemovals): void {
  if (removals.keys.length === 0) return
  const store = removedCopyStore(graph)
  store.removals.push(removals)
  while (store.removals.length > DEFAULT_HISTORY_LIMIT) {
    const oldest = store.removals.shift()
    for (const [ownerId, copyId] of oldest?.keys ?? []) {
      const copies = store.byOwner.get(ownerId)
      // A later sync may have removed the same copy again; that one stays.
      if (!copies || copies.get(copyId)?.removals !== oldest) continue
      copies.delete(copyId)
      if (copies.size === 0) store.byOwner.delete(ownerId)
    }
  }
}

/**
 * Moves the copies the syncs removed along with the copies `renames` renames, such as a nested
 * instance an outer variant switch names after another layer: a removed copy inside it, its
 * layers, and what the owner overrode on them take the paths the renamed copy now starts. The
 * renames are read before any is applied, so a history putting the old ids back moves them back.
 */
export function renameRemovedCopies(graph: SceneGraph, renames: ReadonlyMap<string, string>): void {
  const store = removedCopies.get(graph)
  if (!store) return
  const moves = [...renames].flatMap(([from, to]) => {
    const source = parseInstanceLayerId(from)
    const target = parseInstanceLayerId(to)
    return source && target && source.owner === target.owner && store.byOwner.has(source.owner)
      ? [{ owner: source.owner, from: source.path, to: target.path }]
      : []
  })
  if (moves.length === 0) return
  // The longest renamed path a removed path goes through is the copy holding it most closely.
  moves.sort((left, right) => right.from.length - left.from.length)
  for (const owner of new Set(moves.map((move) => move.owner))) {
    const ownMoves = moves.filter((move) => move.owner === owner)
    const rebase = (path: readonly string[]): readonly string[] => {
      const move = ownMoves.find(({ from }) => pathStartsWith(path, from))
      return move ? [...move.to, ...path.slice(move.from.length)] : path
    }
    const rebaseId = (id: string): string => {
      const address = parseInstanceLayerId(id)
      return address?.owner === owner ? instanceLayerId(owner, rebase(address.path)) : id
    }
    const copies = store.byOwner.get(owner)
    if (!copies) continue
    // A removal names the copies it kept, so their keys move along. A copy a later removal kept
    // again belongs to that one. One pass reads every key as it was, as renames can chain.
    for (const removals of new Set([...copies.values()].map((entry) => entry.removals)))
      removals.keys = removals.keys.map(([ownerId, copyId]) =>
        ownerId === owner && copies.get(copyId)?.removals === removals
          ? [ownerId, rebaseId(copyId)]
          : [ownerId, copyId]
      )
    const moved = new Map<string, RemovedCopy>()
    for (const [copyId, entry] of copies) {
      moved.set(rebaseId(copyId), {
        nodes: entry.nodes.map((node) => ({
          ...node,
          id: rebaseId(node.id),
          parentId: node.parentId === null ? null : rebaseId(node.parentId),
          childIds: node.childIds.map(rebaseId)
        })),
        overrides: new Map(
          [...entry.overrides].map(([key, fields]) => [
            overridePathKey(rebase(parseOverridePathKey(key))),
            fields
          ])
        ),
        removals: entry.removals
      })
    }
    store.byOwner.set(owner, moved)
  }
}

const activeRemovals = new WeakMap<SceneGraph, CopyRemovals>()

/**
 * Runs `fn` with every copy the syncs inside it remove kept as one group: one edit's syncs, however
 * many components they reach, take one place in the history of removals.
 */
export function groupCopyRemovals<T>(graph: SceneGraph, fn: (removals: CopyRemovals) => T): T {
  const active = activeRemovals.get(graph)
  if (active) return fn(active)
  const removals: CopyRemovals = { keys: [] }
  activeRemovals.set(graph, removals)
  try {
    return fn(removals)
  } finally {
    activeRemovals.delete(graph)
    keepCopyRemovals(graph, removals)
  }
}

/**
 * Brings back the copy `copyId` the sync removed from its owner, with the same layers and
 * overrides, as Figma restores an instance's override when the layer's deletion is undone.
 */
export function restoreRemovedCopy(
  graph: SceneGraph,
  context: InstanceSyncContext,
  copyId: string,
  parentId: string
): SceneNode | undefined {
  const store = removedCopyStore(graph)
  const removed = store.byOwner.get(context.owner.id)
  const entry = removed?.get(copyId)
  if (!removed || !entry) return undefined
  removed.delete(copyId)
  if (removed.size === 0) store.byOwner.delete(context.owner.id)
  const root = entry.nodes.at(0)
  if (!root || graph.nodes.has(root.id)) return undefined
  // A layer inside that came back on its own since, such as a child moved back into the
  // component first, stays as it is now, with its overrides; the sync moves it in.
  const live = new Set<string>()
  for (const node of entry.nodes)
    if (graph.nodes.has(node.id) || (node.parentId && live.has(node.parentId))) live.add(node.id)
  for (const node of entry.nodes) {
    if (live.has(node.id)) continue
    const { id, type, parentId: nodeParent, childIds: _childIds, ...props } = structuredClone(node)
    graph.createNodeWithId(id, type, id === root.id ? parentId : nodeParent, props)
  }
  const livePaths = [...live].flatMap((id) => {
    const address = parseInstanceLayerId(id)
    return address ? [address.path] : []
  })
  const restored = [...entry.overrides].filter(
    ([key]) => !livePaths.some((path) => pathStartsWith(parseOverridePathKey(key), path))
  )
  if (restored.length > 0) {
    graph.willChangeNode(context.owner)
    for (const [key, fields] of restored)
      context.owner.instanceOverrides.layers.set(key, new Map(fields))
    // Written through updateNode, so collaboration sends the owner's overrides with the copy.
    graph.updateNode(context.owner.id, { instanceOverrides: context.owner.instanceOverrides })
  }
  return graph.nodes.get(root.id)
}

/** What the owner overrides on the layers of a copy about to go: at their paths, and below. */
function overridesOf(owner: SceneNode, nodes: readonly SceneNode[]): Map<string, OverrideFields> {
  const paths = nodes.flatMap((node) => {
    const address = parseInstanceLayerId(node.id)
    return address?.owner === owner.id ? [address.path] : []
  })
  const keys = new Set(paths.map(overridePathKey))
  const overrides = new Map<string, OverrideFields>()
  for (const [key, fields] of owner.instanceOverrides.layers) {
    const path = parseOverridePathKey(key)
    if (keys.has(key) || (paths.length > 0 && pathStartsWith(path, paths[0])))
      overrides.set(key, new Map(fields))
  }
  return overrides
}

/**
 * Deletes the copies the sync left over: ones whose layer left the component or was deleted.
 * Layers the instance owns, such as slot content, are never reached.
 */
export function removeLeftoverCopies(
  graph: SceneGraph,
  context: InstanceSyncContext,
  removals: CopyRemovals
): void {
  const store = removedCopyStore(graph)
  const { owner } = context
  for (const id of context.leftovers) {
    const node = graph.nodes.get(id)
    if (!node || context.matched.has(id)) continue
    const nodes: SceneNode[] = []
    const collect = (current: SceneNode) => {
      nodes.push(structuredClone(current))
      for (const child of graph.getChildren(current.id)) collect(child)
    }
    collect(node)
    const overrides = overridesOf(owner, nodes)
    if (overrides.size > 0) {
      graph.willChangeNode(owner)
      for (const key of overrides.keys()) owner.instanceOverrides.layers.delete(key)
      graph.updateNode(owner.id, { instanceOverrides: owner.instanceOverrides })
    }
    let copies = store.byOwner.get(owner.id)
    if (!copies) {
      copies = new Map()
      store.byOwner.set(owner.id, copies)
    }
    copies.set(id, { nodes, overrides, removals })
    removals.keys.push([owner.id, id])
    graph.deleteNode(id)
  }
  context.leftovers.clear()
}
