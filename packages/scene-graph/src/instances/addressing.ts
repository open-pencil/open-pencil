import { isEqual } from 'es-toolkit/predicate'

import type { SceneGraph } from '../graph'
import { composedOverride } from '../interactions/claims'
import type { SceneNode } from '../types'
import {
  instanceLayerId,
  layerSegments,
  overridePathKey,
  parseInstanceLayerId,
  parseOverridePathKey
} from './layer-ids'
import {
  deleteInstanceOverride,
  getInstanceOverride,
  hasInstanceOverride,
  instanceOverridesAt,
  setInstanceOverride,
  swappedInMissingComponent,
  type InstanceOverrideField,
  type OverridePath
} from './overrides'
import { layerOverrideValue } from './overrides/values'

/** The instance that records a layer's overrides, and the layer's path in it. */
export interface OverrideTarget {
  owner: SceneNode
  path: OverridePath
}

/**
 * Where overrides of `node` are recorded: on the outermost instance its id names, at its path,
 * or on the node itself when it is an instance of its own. Layers that are not copies, such as
 * slot content an instance holds, have no override target.
 */
export function overrideTarget(graph: SceneGraph, node: SceneNode): OverrideTarget | undefined {
  const address = parseInstanceLayerId(node.id)
  if (address) {
    const owner = graph.getNode(address.owner)
    return owner ? { owner, path: address.path } : undefined
  }
  return node.type === 'INSTANCE' ? { owner: node, path: [] } : undefined
}

/**
 * Records a field of `node` as overridden on the instance that holds its overrides, with `value`
 * or else what the layer shows now (`layerOverrideValue`). Returns that instance, which the
 * caller updates; layers that are not copies or instances have none.
 */
export function setLayerOverride(
  graph: SceneGraph,
  node: SceneNode,
  field: InstanceOverrideField,
  value: unknown = layerOverrideValue(node, field)
): SceneNode | undefined {
  const target = overrideTarget(graph, node)
  if (!target) return undefined
  // Reported first, so an edit that records the instance keeps it as it was before this write.
  graph.willChangeNode(target.owner)
  setInstanceOverride(target.owner.instanceOverrides, target.path, field, value)
  return target.owner
}

/** The value of `field` overridden on `node`, as the instance holding its overrides records it. */
export function getLayerOverride(
  graph: SceneGraph,
  node: SceneNode,
  field: InstanceOverrideField
): unknown {
  const target = overrideTarget(graph, node)
  return target
    ? getInstanceOverride(target.owner.instanceOverrides, target.path, field)
    : undefined
}

/** Whether `field` of `node` is overridden, so instance sync leaves it alone. */
export function hasLayerOverride(
  graph: SceneGraph,
  node: SceneNode,
  field: InstanceOverrideField
): boolean {
  const target = overrideTarget(graph, node)
  return !!target && hasInstanceOverride(target.owner.instanceOverrides, target.path, field)
}

/**
 * Stops recording `field` of `node` as overridden. Returns the instance that held it, which the
 * caller updates, or undefined when nothing was recorded.
 */
export function deleteLayerOverride(
  graph: SceneGraph,
  node: SceneNode,
  field: InstanceOverrideField
): SceneNode | undefined {
  const target = overrideTarget(graph, node)
  if (!target || !hasInstanceOverride(target.owner.instanceOverrides, target.path, field))
    return undefined
  graph.willChangeNode(target.owner)
  deleteInstanceOverride(target.owner.instanceOverrides, target.path, field)
  return target.owner
}

/** The fields overridden on `node`, empty when it is not a copy or nothing is overridden. */
export function overriddenFields(
  graph: SceneGraph,
  node: SceneNode
): ReadonlySet<InstanceOverrideField> {
  const target = overrideTarget(graph, node)
  return new Set(
    target ? instanceOverridesAt(target.owner.instanceOverrides, target.path).keys() : []
  )
}

/**
 * The keys of what `owner` overrides on `nodes`, copies about to go, and below the instances among
 * them, whose copies may be gone already. Only an instance has layers at longer paths than its
 * own, so other copies are looked up directly, and the owner's overrides are read at most once.
 */
export function overrideKeysOf(owner: SceneNode, nodes: readonly SceneNode[]): Set<string> {
  const { layers } = owner.instanceOverrides
  const keys = new Set<string>()
  const instances = new Set<string>()
  if (layers.size === 0) return keys
  for (const node of nodes) {
    const address = parseInstanceLayerId(node.id)
    if (address?.owner !== owner.id) continue
    const key = overridePathKey(address.path)
    if (layers.has(key)) keys.add(key)
    if (node.type === 'INSTANCE') instances.add(key)
  }
  if (instances.size === 0) return keys
  for (const key of layers.keys()) {
    const path = parseOverridePathKey(key)
    if (path.some((_, index) => instances.has(overridePathKey(path.slice(0, index))))) keys.add(key)
  }
  return keys
}

/**
 * Whether the nested instance at `path` shows another component than its component layer: its
 * owner records the component it shows there, as `shownComponentId` reads it, or one the
 * document lacks.
 */
export function isSwappedAt(owner: SceneNode, path: OverridePath): boolean {
  const recorded = getInstanceOverride(owner.instanceOverrides, path, 'componentId')
  return typeof recorded === 'string' || swappedInMissingComponent(recorded) !== undefined
}

/** Whether a copy of an instance is swapped, so its contents come from its own component. */
export function isSwappedCopy(graph: SceneGraph, instance: SceneNode): boolean {
  const target = overrideTarget(graph, instance)
  return target !== undefined && target.path.length > 0 && isSwappedAt(target.owner, target.path)
}

/** Where the layers of the component `path` reaches start: after its last swapped instance. */
function sourcePathStart(owner: SceneNode, path: OverridePath): number {
  for (let length = path.length - 1; length >= 1; length--)
    if (isSwappedAt(owner, path.slice(0, length))) return length
  return 0
}

/**
 * The id of the component layer `path` copies inside `owner`. Without swaps that is the layer
 * of the owner's component at `path`: its own layer, or the copy inside one of its nested
 * instances. Below a swapped nested instance it is a layer of the component swapped in.
 */
export function sourceLayerId(owner: SceneNode, path: OverridePath): string {
  const [first, ...rest] = path.slice(sourcePathStart(owner, path))
  return rest.length === 0 ? first : instanceLayerId(first, rest)
}

/** The component layer a copy shows before its overrides, when it still exists. */
export function instanceLayerSource(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  const target = overrideTarget(graph, node)
  if (!target || target.path.length === 0) return undefined
  return componentLayerAt(graph, target.path.slice(sourcePathStart(target.owner, target.path)))
}

/**
 * The layer of a component that `path`, counted from an instance of it, addresses: the
 * component's own layer, or the copy inside one of its nested instances.
 */
export function componentLayerAt(
  graph: SceneGraph,
  path: readonly string[]
): SceneNode | undefined {
  if (path.length === 0) return undefined
  const [head, ...tail] = path
  const source = graph.getNode(tail.length === 0 ? head : instanceLayerId(head, tail))
  if (source) return source
  // A layer of an instance's own inside the component, such as slot content its component gave
  // it, is not a copy: its path crosses the instances holding it before naming it. A path through
  // a component, whose copy a claimed slot turned into an instance, goes on from that component.
  for (let held = 1; held < path.length; held++) {
    const [first, ...rest] = path.slice(held)
    const candidate = graph.getNode(rest.length === 0 ? first : instanceLayerId(first, rest))
    if (!candidate) continue
    const startsInComponent = graph.getNode(path[held - 1])?.type === 'COMPONENT'
    if (startsInComponent || isEqual(layerSegments(graph, candidate), path)) return candidate
  }
  return undefined
}

/**
 * The component layers a copy derives from, nearest first: the layer it copies, that layer's own
 * source when it is a copy inside a nested instance, and so on to a component's own layer.
 */
export function instanceLayerLineage(graph: SceneGraph, node: SceneNode): SceneNode[] {
  const lineage: SceneNode[] = []
  for (let source = instanceLayerSource(graph, node); source;) {
    if (lineage.includes(source)) break
    lineage.push(source)
    source = instanceLayerSource(graph, source)
  }
  return lineage
}

/**
 * What the layers a copy derives from override, nearest first: a tab's label its Tabs instance
 * sets inside a Dialog component, say. A copy shows those values through the layers it copies.
 * Layers from the first one `ends` accepts on are left out.
 */
export function lineageOverrides(
  graph: SceneGraph,
  copy: SceneNode,
  ends: (source: SceneNode) => boolean = () => false
): Map<InstanceOverrideField, unknown> {
  const fields = new Map<InstanceOverrideField, unknown>()
  for (const source of instanceLayerLineage(graph, copy)) {
    if (ends(source)) break
    const target = overrideTarget(graph, source)
    if (!target) continue
    for (const [field, value] of instanceOverridesAt(target.owner.instanceOverrides, target.path))
      fields.set(
        field,
        fields.has(field) ? composedOverride(field, value, fields.get(field)) : value
      )
  }
  return fields
}
