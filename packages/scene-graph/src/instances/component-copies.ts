import { omit } from 'es-toolkit/object'

import { unbindComponentProperties } from '../components/properties'
import { cloneNodeProps } from '../copy'
import type { SceneGraph } from '../graph'
import type { SceneNode } from '../types'
import { instanceLayerLineage, overrideTarget } from './addressing'
import { INSTANCE_ROOT_SYNC_PROPS } from './fields'
import {
  instanceLayerId,
  isInstanceLayerId,
  overridePathKey,
  parseInstanceLayerId
} from './layer-ids'
import {
  createInstanceOverrideState,
  forEachInstanceOverride,
  setInstanceOverride,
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

/** An instance of `componentId` that sits where `like`, a layer showing that component, sits. */
export function createInstanceLike(
  graph: SceneGraph,
  componentId: string,
  parentId: string,
  like: SceneNode
): SceneNode | null {
  const own = omit(cloneNodeProps(like, componentId), ['type', ...INSTANCE_ROOT_SYNC_PROPS])
  return graph.createInstance(componentId, parentId, { ...own, ...NO_COMPONENT_IDENTITY })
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

function pathThroughCopy(copyPath: OverridePath, layerPath: OverridePath): OverridePath {
  const holderDepth = copyPath.length - 1
  return [...copyPath, ...layerPath.slice(holderDepth)]
}

function turnIntoInstance(graph: SceneGraph, copy: SceneNode, main: SceneNode): void {
  const target = overrideTarget(graph, copy)
  if (!target) {
    return
  }
  const { owner, path } = target
  const inside = new Map<string, OverridePath>()
  const renames = new Map<string, string>()
  for (const { node } of graph.flattenTree(copy.id)) {
    const address = parseInstanceLayerId(node.id)
    if (address?.owner !== owner.id) {
      continue
    }
    inside.set(overridePathKey(address.path), address.path)
    renames.set(node.id, instanceLayerId(owner.id, pathThroughCopy(path, address.path)))
  }
  const isInside = (inner: OverridePath) =>
    inner.some((_, index) => inside.has(overridePathKey(inner.slice(0, index + 1))))
  const overrides = createInstanceOverrideState()
  forEachInstanceOverride(owner.instanceOverrides, (inner, field, value) =>
    setInstanceOverride(
      overrides,
      isInside(inner) ? pathThroughCopy(path, inner) : inner,
      field,
      value
    )
  )
  graph.renameNodes(renames)
  graph.updateNode(owner.id, { instanceOverrides: overrides })
  graph.updateNode(copy.id, { ...NO_COMPONENT_IDENTITY, type: 'INSTANCE', componentId: main.id })
}

/**
 * Turns the components and sets in a layer, itself included, into the frames they look like, where
 * no main component is left to show. What the instances among them show stays.
 */
export function turnComponentsIntoFrames(graph: SceneGraph, nodeId: string): void {
  const node = graph.getNode(nodeId)
  if (!node || node.type === 'INSTANCE') {
    return
  }
  if (node.type === 'COMPONENT' || node.type === 'COMPONENT_SET') {
    const definitions = node.componentPropertyDefinitions
    graph.updateNode(nodeId, { ...NO_COMPONENT_IDENTITY, type: 'FRAME' })
    unbindComponentProperties(graph, nodeId, definitions)
  }
  for (const childId of node.childIds) {
    turnComponentsIntoFrames(graph, childId)
  }
}
