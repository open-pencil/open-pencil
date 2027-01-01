import { omit, pick } from 'es-toolkit/object'
import { isEqual } from 'es-toolkit/predicate'

import { unbindComponentProperties } from '../components/properties'
import { resolvedEnds } from '../connectors/ends'
import { attachedConnectors } from '../connectors/layout'
import { cloneNodeProps } from '../copy'
import type { SceneGraph } from '../graph'
import { composedOverride } from '../interactions/claims'
import { mapInteractionReferences } from '../interactions/references'
import { withoutPluginData } from '../plugin-data/field'
import { OPEN_PENCIL_PLUGIN_DATA } from '../plugin-data/fields'
import type { ConnectorEndpoint, SceneNode } from '../types'
import {
  instanceLayerLineage,
  lineageOverrides,
  overrideTarget,
  type OverrideTarget
} from './addressing'
import { retargetedOverride } from './adopt'
import { sourceInTargetCoordinates } from './coordinates'
import { INSTANCE_ROOT_SYNC_PROPS, instanceFieldOwner, overrideClaim } from './fields'
import { followedLayerId } from './followed-layer'
import { refreshInteractions } from './interactions'
import {
  instanceLayerId,
  instanceScope,
  isInstanceLayerId,
  overridePathKey,
  parseInstanceLayerId,
  type InstanceScope
} from './layer-ids'
import { isComponentOrSet, isShownCopy } from './main-placement'
import {
  createInstanceOverrideState,
  forEachInstanceOverride,
  getInstanceOverride,
  hasInstanceOverride,
  setInstanceOverride,
  type InstanceOverrideField,
  type InstanceOverrideState,
  type OverridePath
} from './overrides'

const NO_COMPONENT_IDENTITY = {
  componentPropertyDefinitions: [],
  componentPropertyValues: {},
  variantPropSpecs: [],
  componentKey: null,
  publishId: null,
  sharedSymbolVersion: null,
  publishedVersion: null,
  isPublishable: false,
  isSymbolPublishable: false,
  symbolDescription: '',
  symbolLinks: []
} satisfies Partial<SceneNode>

/** The main component a component's copy in an instance shows, when it still exists. */
export function shownMainComponent(graph: SceneGraph, copy: SceneNode): SceneNode | undefined {
  if (copy.type !== 'COMPONENT') {
    return undefined
  }
  const main = instanceLayerLineage(graph, copy).at(-1)
  return main?.type === 'COMPONENT' && !isInstanceLayerId(main.id) ? main : undefined
}

/** The fields a layer's own claims in `self` keep as the layer shows them. */
function claimedFields(self: InstanceOverrideState['self']): Set<string> {
  return new Set(
    [...self.keys()].flatMap((field) => {
      const claim = overrideClaim(field)
      if (claim?.kind === 'binding') return ['boundVariables', 'variableBindingScales']
      if (claim?.kind === 'interaction') return ['interactions']
      return claim?.kind === 'mode' ? ['variableModes'] : [field]
    })
  )
}

/**
 * An instance of `componentId` that sits where `like`, a layer showing that component, sits, with
 * `overrides`, which `takenCopyOverrides` gives for a copy of the component.
 */
export function createInstanceLike(
  graph: SceneGraph,
  componentId: string,
  parentId: string,
  like: SceneNode,
  overrides: InstanceOverrideState = createInstanceOverrideState()
): SceneNode | null {
  const claimed = claimedFields(overrides.self)
  const followed = INSTANCE_ROOT_SYNC_PROPS.filter((field) => {
    const owner = instanceFieldOwner(field)
    return !claimed.has(field) && !(owner && claimed.has(owner))
  })
  const own = omit(cloneNodeProps(like, componentId), ['type', ...followed])
  const component = graph.getNode(componentId)
  const shown = component && sourceInTargetCoordinates(component, like.componentScale)
  const instance = graph.createInstance(componentId, parentId, {
    ...(shown && pick(cloneNodeProps(shown, componentId), followed)),
    ...own,
    ...NO_COMPONENT_IDENTITY,
    instanceOverrides: overrides
  })
  if (instance) {
    const ids = copyLayerIds(graph, like, instanceScope(instance)).set(like.id, instance.id)
    graph.updateNode(instance.id, { instanceOverrides: claimsWithRenamed(instance, ids) })
    refreshInteractions(graph, [
      instance,
      ...graph.flattenTree(instance.id).map(({ node }) => node)
    ])
  }
  return instance
}

/** What sources between a copy and the main component it shows override on it, nearest first. */
function overridesAbove(
  graph: SceneGraph,
  layer: SceneNode,
  main: SceneNode
): Map<InstanceOverrideField, unknown> {
  return lineageOverrides(
    graph,
    layer,
    (source) => source === main || graph.isDescendant(source.id, main.id)
  )
}

/**
 * What an instance of `main` in the place of `copy`, a component's copy in an instance, overrides
 * to show the same: what the outermost instance overrides on it and the layers in it, and what the
 * instances between the two do.
 */
function shownCopyOverrides(
  graph: SceneGraph,
  copy: SceneNode,
  main: SceneNode
): InstanceOverrideState {
  const overrides = createInstanceOverrideState()
  const target = overrideTarget(graph, copy)
  if (!target) {
    return overrides
  }
  const { owner, path } = target
  const layers = copyLayers(graph, copy, target)
  const pathFrom = (layerPath: OverridePath) => layerPath.slice(path.length - 1)
  const isInside = layersHold(layers)
  forEachInstanceOverride(owner.instanceOverrides, (layerPath, field, value) => {
    if (isEqual(layerPath, path)) {
      setInstanceOverride(overrides, [], field, value)
    } else if (isInside(layerPath)) {
      setInstanceOverride(overrides, pathFrom(layerPath), field, value)
    }
  })
  for (const { node, path: layerPath } of [{ node: copy, path: null }, ...layers]) {
    const from = layerPath ? pathFrom(layerPath) : []
    for (const [field, value] of overridesAbove(graph, node, main)) {
      const shown = hasInstanceOverride(overrides, from, field)
        ? composedOverride(field, value, getInstanceOverride(overrides, from, field))
        : value
      setInstanceOverride(overrides, from, field, shown)
    }
  }
  return overrides
}

/**
 * As `shownCopyOverrides`, for an instance that leaves the one showing `copy`: its interactions
 * with the copy itself and layers outside it go to the ones they meant there.
 */
export function takenCopyOverrides(
  graph: SceneGraph,
  copy: SceneNode,
  main: SceneNode
): InstanceOverrideState {
  const address = parseInstanceLayerId(copy.id)
  const taken = createInstanceOverrideState()
  forEachInstanceOverride(shownCopyOverrides(graph, copy, main), (path, field, value) => {
    const id =
      address && path.length > 0
        ? instanceLayerId(address.owner, [...address.path.slice(0, -1), ...path])
        : copy.id
    const target = (named: string) => {
      const followed = followedLayerId(graph, { id }, named)
      const isInCopy = followed !== copy.id && graph.isDescendant(followed, copy.id)
      return isInCopy ? named : followed
    }
    setInstanceOverride(taken, path, field, retargetedOverride(field, value, target))
  })
  return taken
}

interface CopyLayer {
  readonly node: SceneNode
  readonly path: OverridePath
}

/** The layers in a copy that the instance recording its overrides names. */
function copyLayers(graph: SceneGraph, copy: SceneNode, { owner }: OverrideTarget): CopyLayer[] {
  return graph.flattenTree(copy.id).flatMap(({ node }) => {
    const address = parseInstanceLayerId(node.id)
    return address?.owner === owner.id ? [{ node, path: address.path }] : []
  })
}

/** The ids the layers in `copy` have in an instance of its component with `scope`, by their ids now. */
function copyLayerIds(
  graph: SceneGraph,
  copy: SceneNode,
  { owner, prefix }: InstanceScope
): Map<string, string> {
  const target = overrideTarget(graph, copy)
  const layers = target ? copyLayers(graph, copy, target) : []
  const pathStart = target ? target.path.length - 1 : 0
  return new Map(
    layers.map(({ node, path }) => [
      node.id,
      instanceLayerId(owner, [...prefix, ...path.slice(pathStart)])
    ])
  )
}

/** Tells whether a path names one of these layers or one in it. */
function layersHold(layers: readonly CopyLayer[]): (path: OverridePath) => boolean {
  const keys = new Set(layers.map(({ path }) => overridePathKey(path)))
  return (path) => path.some((_, index) => keys.has(overridePathKey(path.slice(0, index + 1))))
}

/**
 * Turns the outermost copies of components among `layers`, which an instance shows, and below them
 * into instances of those components, and returns them. What the instance overrides on and inside
 * one stays.
 */
export function turnCopiesIntoInstances(
  graph: SceneGraph,
  layers: readonly SceneNode[]
): SceneNode[] {
  return layers.flatMap((layer) => {
    if (layer.type === 'INSTANCE') {
      return []
    }
    const main = shownMainComponent(graph, layer)
    if (!main) {
      return turnCopiesIntoInstances(graph, graph.getChildren(layer.id))
    }
    turnIntoInstance(graph, layer, main)
    return [layer]
  })
}

/** Ends on the renamed layers, which `connectorEndId` cannot find from a shown connector's id. */
function copiedConnectorEnds(
  graph: SceneGraph,
  copy: SceneNode,
  renames: ReadonlyMap<string, string>
) {
  const renamedEnd = (own: ConnectorEndpoint | null, resolved: ConnectorEndpoint | null) => {
    const nodeId = resolved?.nodeId && renames.get(resolved.nodeId)
    return resolved && nodeId ? { ...resolved, nodeId } : own
  }
  return attachedConnectors(graph, [copy.id])
    .filter(({ id }) => isInstanceLayerId(id))
    .map((connector) => {
      const resolved = resolvedEnds(graph, connector)
      const ends = {
        connectorStart: renamedEnd(connector.connectorStart, resolved.connectorStart),
        connectorEnd: renamedEnd(connector.connectorEnd, resolved.connectorEnd)
      }
      return [connector.id, ends] as const
    })
}

/** What an instance claims, its interactions with renamed layers going to them. */
function claimsWithRenamed(
  { instanceOverrides }: SceneNode,
  renames: ReadonlyMap<string, string>
): InstanceOverrideState {
  const claims = { ...instanceOverrides, ...createInstanceOverrideState() }
  const target = (named: string) => renames.get(named) ?? named
  forEachInstanceOverride(instanceOverrides, (path, field, value) =>
    setInstanceOverride(claims, path, field, retargetedOverride(field, value, target))
  )
  return claims
}

/** Interactions that go to the renamed layers from outside them, as `copiedConnectorEnds` gives ends. */
function interactionsWithRenamed(
  graph: SceneGraph,
  renames: ReadonlyMap<string, string>
): Array<readonly [string, Pick<SceneNode, 'interactions' | 'instanceOverrides'>]> {
  return [...graph.nodes.values()].flatMap((node) => {
    if ((node.interactions.length === 0 && node.type !== 'INSTANCE') || renames.has(node.id)) {
      return []
    }
    const links = {
      interactions: mapInteractionReferences(node.interactions, {
        target: (named) => renames.get(followedLayerId(graph, node, named)) ?? named
      }),
      instanceOverrides: claimsWithRenamed(node, renames)
    }
    return isEqual(links, pick(node, ['interactions', 'instanceOverrides']))
      ? []
      : [[node.id, links] as const]
  })
}

function turnIntoInstance(graph: SceneGraph, copy: SceneNode, main: SceneNode): void {
  const target = overrideTarget(graph, copy)
  if (!target) {
    return
  }
  const { owner, path } = target
  const layers = copyLayers(graph, copy, target)
  const isInside = layersHold(layers)
  const renames = copyLayerIds(graph, copy, instanceScope(copy))
  const renamed = (named: string) => renames.get(named) ?? named
  const overrides = createInstanceOverrideState()
  forEachInstanceOverride(owner.instanceOverrides, (layerPath, field, value) => {
    if (isInside(layerPath)) {
      return
    }
    const id = layerPath.length > 0 ? instanceLayerId(owner.id, layerPath) : owner.id
    const target = (named: string) => renames.get(followedLayerId(graph, { id }, named)) ?? named
    setInstanceOverride(overrides, layerPath, field, retargetedOverride(field, value, target))
  })
  forEachInstanceOverride(shownCopyOverrides(graph, copy, main), (layerPath, field, value) =>
    setInstanceOverride(
      overrides,
      [...path, ...layerPath],
      field,
      retargetedOverride(field, value, renamed)
    )
  )
  const joinedEnds = copiedConnectorEnds(graph, copy, renames)
  const linked = interactionsWithRenamed(graph, renames)
  graph.renameNodes(renames)
  for (const [connectorId, ends] of joinedEnds) {
    graph.updateNode(connectorId, ends)
  }
  for (const [id, links] of linked) {
    graph.updateNode(id, links)
  }
  graph.updateNode(owner.id, { instanceOverrides: overrides })
  graph.updateNode(copy.id, { ...NO_COMPONENT_IDENTITY, type: 'INSTANCE', componentId: main.id })
  refreshInteractions(
    graph,
    layers.map(({ node }) => node)
  )
}

/** Whether a layer or one in it, outside the instances it holds, is a component, a set or a copy of one. */
export function holdsComponents(graph: SceneGraph, nodeId: string): boolean {
  const node = graph.getNode(nodeId)
  if (!node || node.type === 'INSTANCE') {
    return false
  }
  return isComponentOrSet(node) || node.childIds.some((id) => holdsComponents(graph, id))
}

/**
 * Turns the components and sets in a layer, itself included, into the frames they look like, where
 * no main component is left to show. What the instances among them show stays.
 */
export function turnComponentsIntoFrames(
  graph: SceneGraph,
  nodeId: string,
  turns: (component: SceneNode) => boolean = () => true
): void {
  const node = graph.getNode(nodeId)
  if (!node || node.type === 'INSTANCE') {
    return
  }
  if (isComponentOrSet(node) && turns(node)) {
    const definitions = node.componentPropertyDefinitions
    graph.updateNode(nodeId, {
      ...NO_COMPONENT_IDENTITY,
      type: 'FRAME',
      pluginData: withoutPluginData(node.pluginData, [OPEN_PENCIL_PLUGIN_DATA.nodeType])
    })
    unbindComponentProperties(graph, nodeId, definitions)
  }
  for (const childId of node.childIds) {
    turnComponentsIntoFrames(graph, childId, turns)
  }
}

/**
 * As `turnComponentsIntoFrames`, for layers an instance shows: a main component that an older
 * build or a merge left among them stays one, as instances anywhere may show it.
 */
export function turnCopiesIntoFrames(graph: SceneGraph, layerIds: readonly string[]): void {
  for (const id of layerIds) {
    turnComponentsIntoFrames(graph, id, (component) => isShownCopy(graph, component))
  }
}
