// Graphs saved before copies inside instances were named by their paths, brought to that model.
import type { SceneGraph } from '../graph'
import { isOwnedSlotContent, ownsSlotContent } from '../slots/frames'
import type { SceneNode } from '../types'
import {
  copyLayerId,
  instanceScope,
  isInstanceLayerId,
  parseInstanceLayerId,
  type InstanceLayerAddress,
  type InstanceScope
} from './layer-ids'
import {
  createInstanceOverrideState,
  getInstanceOverride,
  setInstanceOverride,
  swappedInMissingComponent,
  type InstanceOverrideState
} from './overrides'
import { layerOverrideValue } from './overrides/values'

type LegacyFields = Map<string, Map<string, unknown>>

/**
 * The overrides an owner kept by copy id: deserialized ones, or a structured clone of a state
 * from before copies were named by their paths, which held them as `descendants`.
 */
function takeLegacyCopies(state: InstanceOverrideState): LegacyFields | undefined {
  const stored: unknown = state.legacyCopies ?? Reflect.get(state, 'descendants')
  Reflect.deleteProperty(state, 'legacyCopies')
  Reflect.deleteProperty(state, 'descendants')
  if (!(state.layers instanceof Map)) state.layers = new Map()
  return stored instanceof Map ? (stored as LegacyFields) : undefined
}

interface Migration {
  readonly graph: SceneGraph
  /** Each copy's planned id, by its current one. */
  readonly renames: Map<string, string>
  /** Legacy overrides by the copy id they named, merged across the owners that held them. */
  readonly legacy: LegacyFields
  readonly owners: Set<string>
  /** The copies migrated so far, under the ids they had, which name no instance of their own. */
  readonly copies: Set<string>
  /** Layers found to be an instance's own, which hold what was recorded for them as copies. */
  readonly settled: Set<string>
  /** The layers whose subtrees were searched for instances already. */
  readonly walked: Set<string>
}

/** The source a copy was linked to before: an owner's record, or its own `componentId`. */
function legacySource(migration: Migration, copy: SceneNode): string | undefined {
  const recorded = migration.legacy.get(copy.id)?.get('sourceComponentId')
  if (typeof recorded === 'string') return recorded
  return copy.componentId ?? undefined
}

/**
 * What an override saved in the earlier shape records: most of those only flagged a field, and
 * the layer they flagged holds what it overrode, null included, such as automatic line height.
 */
function legacyValue(layer: SceneNode, field: string, value: unknown): unknown {
  const shown = layerOverrideValue(layer, field)
  return shown === undefined ? value : shown
}

function current(migration: Migration, id: string): string {
  return migration.renames.get(id) ?? id
}

/** Pairs component layers with the copies an instance holds of them, the way sync used to. */
function pairCopies(
  migration: Migration,
  sources: SceneNode[],
  targets: SceneNode[],
  scope: InstanceScope
): Array<[SceneNode, SceneNode]> {
  const pairs: Array<[SceneNode, SceneNode]> = []
  const pairedSources = new Set<SceneNode>()
  const pairedTargets = new Set<SceneNode>()
  const pair = (source: SceneNode, target: SceneNode) => {
    pairs.push([source, target])
    pairedSources.add(source)
    pairedTargets.add(target)
  }
  const unpaired = <T>(nodes: T[], paired: Set<T>) => nodes.filter((node) => !paired.has(node))
  // Copies named already, then links recorded before, then Figma's stable keys.
  for (const target of targets) {
    const source = sources.find(
      (candidate) =>
        !pairedSources.has(candidate) &&
        (copyLayerId(migration.graph, scope, { id: current(migration, candidate.id) }) ===
          target.id ||
          current(migration, legacySource(migration, target) ?? '') === candidate.id)
    )
    if (source) pair(source, target)
  }
  for (const target of unpaired(targets, pairedTargets)) {
    if (!target.overrideKey) continue
    const source = unpaired(sources, pairedSources).find(
      (candidate) => candidate.overrideKey === target.overrideKey && candidate.type === target.type
    )
    if (source) pair(source, target)
  }
  // Then name and type in order, where the counts leave no doubt. A second copy of a layer
  // another copy stands for is no copy of a namesake.
  const remainingSources = unpaired(sources, pairedSources)
  const remainingTargets = unpaired(targets, pairedTargets).filter(
    (target) => !copiesExistingLayer(migration, target)
  )
  const count = (nodes: SceneNode[], type: string) =>
    nodes.filter((node) => node.type === type).length
  for (const source of remainingSources) {
    if (count(remainingTargets, source.type) > count(remainingSources, source.type)) continue
    const target = remainingTargets.find(
      (candidate) =>
        !pairedTargets.has(candidate) &&
        candidate.type === source.type &&
        candidate.name === source.name
    )
    if (target) pair(source, target)
  }
  return pairs
}

/**
 * The component a copy of a nested instance shows: the one a swap recorded before put in, the one
 * its owner swapped in at its path when the copy is already named by it, or its layer's.
 */
function shownComponent(
  migration: Migration,
  target: SceneNode,
  source: SceneNode,
  owner: SceneNode | undefined,
  address: InstanceLayerAddress | null
): string | null {
  const swapped =
    migration.legacy.get(target.id)?.get('componentId') ??
    (owner && address
      ? getInstanceOverride(owner.instanceOverrides, address.path, 'componentId')
      : undefined)
  if (swappedInMissingComponent(swapped)) {
    return null
  }
  return typeof swapped === 'string' ? current(migration, swapped) : source.componentId
}

/**
 * Whether `target` links to a layer the graph still holds, which makes it a copy of that layer. An
 * instance's `componentId` names the component it shows instead.
 */
function copiesExistingLayer(migration: Migration, target: SceneNode): boolean {
  if (target.type === 'INSTANCE') return false
  const source = legacySource(migration, target)
  return !!source && migration.graph.getNode(current(migration, source)) !== undefined
}

/**
 * Layers left unpaired: a copy of a layer that still exists is a second one, which no `.fig`
 * can address and which sync used to remove, so it goes; others are the instance's own, linked to
 * no component layer.
 */
function settleUnpaired(
  migration: Migration,
  targets: SceneNode[],
  pairs: Array<[SceneNode, SceneNode]>
): void {
  const paired = new Set(pairs.map(([, target]) => target))
  for (const target of targets) {
    if (paired.has(target) || target.type === 'INSTANCE' || isInstanceLayerId(target.id)) continue
    if (copiesExistingLayer(migration, target)) migration.graph.deleteNode(target.id)
    else {
      target.componentId = null
      settleOwn(migration, target)
    }
  }
}

/**
 * Marks a layer found to be the instance's own, and the layers in it, as settled: what was
 * recorded for them as copies is their own value now, so nothing waits to be moved. An instance
 * among them keeps its record, which its own component may still settle.
 */
function settleOwn(migration: Migration, layer: SceneNode): void {
  if (layer.type === 'INSTANCE') return
  migration.settled.add(layer.id)
  for (const child of migration.graph.getChildren(layer.id)) settleOwn(migration, child)
}

function migrateCopies(
  migration: Migration,
  scope: InstanceScope,
  sourceParent: SceneNode,
  targetParent: SceneNode
): void {
  const { graph } = migration
  if (sourceParent.id === targetParent.id || graph.isDescendant(targetParent.id, sourceParent.id))
    return
  // Content of a slot the instance owns is its own and follows no component layer, even where it
  // kept the ids it had as copies: pairing it would undo what the instance changed, such as a
  // nested instance it swapped, or give a layer added in place of a removed default that
  // default's id. Instances placed there are migrated as instances of their own.
  if (ownsSlotContent(graph, targetParent)) return
  const sources = graph.getChildren(sourceParent.id)
  const targets = graph.getChildren(targetParent.id)
  const pairs = pairCopies(migration, sources, targets, scope)
  settleUnpaired(migration, targets, pairs)
  for (const [source, target] of pairs) {
    migration.copies.add(target.id)
    // Sources renamed earlier in this migration are named here by their new ids.
    const id = copyLayerId(migration.graph, scope, { id: current(migration, source.id) })
    if (id !== target.id) migration.renames.set(target.id, id)
    if (target.type !== 'INSTANCE') {
      target.componentId = null
      migrateCopies(migration, scope, source, target)
      continue
    }
    const owner = graph.getNode(scope.owner)
    const address = parseInstanceLayerId(id)
    const shown = shownComponent(migration, target, source, owner, address)
    // Renaming later indexes the copy under its new id; one already named keeps its entry.
    if (target.componentId !== shown) {
      if (target.componentId) graph.instanceIndex.get(target.componentId)?.delete(target.id)
      if (shown)
        graph.instanceIndex.set(shown, (graph.instanceIndex.get(shown) ?? new Set()).add(target.id))
      target.componentId = shown
    }
    // A copy of a nested instance records nothing itself; its owner holds what it overrode.
    if (owner && address) {
      for (const [field, value] of target.instanceOverrides.self)
        setInstanceOverride(
          owner.instanceOverrides,
          address.path,
          field,
          legacyValue(target, field, value)
        )
      if (shown && shown !== source.componentId)
        setInstanceOverride(owner.instanceOverrides, address.path, 'componentId', shown)
    }
    target.instanceOverrides = createInstanceOverrideState()
    // Its copies are named the same whether paired with the component's copies of the layers it
    // shows or with those layers themselves; the component's layers exist even when its copies
    // were never built.
    const component = shown ? graph.getNode(shown) : undefined
    if (component) migrateCopies(migration, instanceScope({ id }), component, target)
  }
}

function migrateOwner(migration: Migration, owner: SceneNode): void {
  if (migration.owners.has(owner.id)) return
  migration.owners.add(owner.id)
  const component = owner.componentId ? migration.graph.getNode(owner.componentId) : undefined
  if (!component) return
  // Copies are named by the component's layers, which may be copies inside it themselves.
  migrateOwners(migration, component)
  migrateCopies(migration, { owner: owner.id, prefix: [] }, component, owner)
}

/**
 * Migrates the instances in `root`'s subtree that are not copies of another one, those inside
 * instances included, such as one placed in an instance's slot: each names its own copies.
 */
function migrateOwners(migration: Migration, root: SceneNode): void {
  if (migration.walked.has(root.id)) return
  migration.walked.add(root.id)
  for (const child of migration.graph.getChildren(root.id)) {
    const isCopy = isInstanceLayerId(child.id) || migration.copies.has(child.id)
    if (child.type === 'INSTANCE' && !isCopy) migrateOwner(migration, child)
    migrateOwners(migration, child)
  }
}

/**
 * Whether `node` is in the shape graphs had before copies inside instances were named by their
 * paths: an instance holding overrides keyed by copy ids, or a layer inside an instance under an
 * id of its own that still links to the layer it copies through `componentId`, which only
 * instances keep now. Layers added to an instance have no such link, so they do not count.
 */
export function isLegacyInstanceLayer(graph: SceneGraph, node: SceneNode): boolean {
  const state = node.instanceOverrides
  if (state.legacyCopies || Reflect.has(state, 'descendants')) return true
  if (node.type === 'INSTANCE' || !node.componentId || isInstanceLayerId(node.id)) return false
  const parent = node.parentId ? graph.getNode(node.parentId) : undefined
  if (!parent || (parent.type !== 'INSTANCE' && !isInstanceLayerId(parent.id))) return false
  return !isOwnedSlotContent(graph, node)
}

/**
 * Whether the graph may hold layers in the earlier shape: overrides keyed by copy ids, or a layer
 * inside an instance under an id of its own outside a slot its instance owns, which may be a copy
 * even without a link to its layer, as imported ones had.
 */
function holdsLegacyLayers(graph: SceneGraph): boolean {
  for (const node of graph.getAllNodes()) {
    const state = node.instanceOverrides
    if (state.legacyCopies || Reflect.has(state, 'descendants')) return true
    if (isInstanceLayerId(node.id)) continue
    const parent = node.parentId ? graph.getNode(node.parentId) : undefined
    if (!parent || (parent.type !== 'INSTANCE' && !isInstanceLayerId(parent.id))) continue
    if (!isOwnedSlotContent(graph, node)) return true
  }
  return false
}

/**
 * Takes the overrides every layer kept by copy id off it: merged by copy across the layers that
 * held them, and as each layer held them, for those a migration cannot place yet.
 */
function takeLegacyOverrides(graph: SceneGraph) {
  const legacy: LegacyFields = new Map()
  const holders = new Map<SceneNode, LegacyFields>()
  for (const node of graph.getAllNodes()) {
    const copies = takeLegacyCopies(node.instanceOverrides)
    if (!copies) continue
    holders.set(node, copies)
    // An instance's own overrides keep their key; their flags take the values it shows.
    const { self } = node.instanceOverrides
    for (const [field, value] of self) self.set(field, legacyValue(node, field, value))
    for (const [id, fields] of copies) {
      const merged = legacy.get(id) ?? new Map<string, unknown>()
      for (const [field, value] of fields) merged.set(field, value)
      legacy.set(id, merged)
    }
  }
  return { legacy, holders }
}

/**
 * Bring a graph whose instance copies have ids of their own, as graphs had before copies were
 * named by their paths, to the current model: copies are renamed `I<owner>;<path>` after the
 * component layers they copy, overrides keyed by copy ids move to their outermost instance by
 * path, and copies stop linking to their sources through `componentId`. Layers that match no
 * component layer stay as the instance's own.
 */
export function migrateInstanceLayers(graph: SceneGraph): void {
  if (!holdsLegacyLayers(graph)) return
  const { legacy, holders } = takeLegacyOverrides(graph)
  const migration: Migration = {
    graph,
    renames: new Map(),
    legacy,
    owners: new Set(),
    copies: new Set(),
    settled: new Set(),
    walked: new Set()
  }
  const root = graph.getNode(graph.rootId)
  if (root) migrateOwners(migration, root)
  if (migration.renames.size === 0 && legacy.size === 0) return

  const unresolved = new Set<string>()
  for (const [copyId, fields] of legacy) {
    const address = parseInstanceLayerId(current(migration, copyId))
    const owner = address ? graph.getNode(address.owner) : undefined
    const copy = graph.getNode(copyId)
    if (copy && !address && !migration.settled.has(copyId)) unresolved.add(copyId)
    if (!address || !owner || !copy) continue
    for (const [field, value] of fields)
      if (field !== 'sourceComponentId' && field !== 'componentId')
        setInstanceOverride(
          owner.instanceOverrides,
          address.path,
          field,
          legacyValue(copy, field, value)
        )
  }
  keepUnresolved(holders, unresolved)
  graph.renameNodes(migration.renames)
}

/**
 * Gives the overrides of copies that stayed unnamed, such as those of an instance whose component
 * has not arrived yet, back to the layers that held them, so a later migration moves them.
 */
function keepUnresolved(holders: Map<SceneNode, LegacyFields>, unresolved: Set<string>): void {
  if (unresolved.size === 0) return
  for (const [holder, copies] of holders) {
    const kept = new Map([...copies].filter(([id]) => unresolved.has(id)))
    if (kept.size > 0) holder.instanceOverrides.legacyCopies = kept
  }
}
