import type { SymbolData } from '#fig/instance-overrides/types'

import { guidToString } from '@open-pencil/kiwi/fig/guid'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { getLayerOverride, savedMissingComponentId } from '@open-pencil/scene-graph/instances'
import {
  forEachInstanceOverride,
  swappedInMissingComponent
} from '@open-pencil/scene-graph/instances/overrides'
import type { GUID } from '@open-pencil/scene-graph/primitives'

import type { SceneNodeToKiwiContext } from './context'

export function missingComponentIds(graph: SceneGraph): string[] {
  const ids: string[] = []
  const add = (component: GUID | undefined) => {
    if (component) {
      ids.push(guidToString(component))
    }
  }
  for (const node of graph.nodes.values()) {
    add(savedMissingComponentId(node))
    forEachInstanceOverride(node.instanceOverrides, (_path, _field, value) =>
      add(swappedInMissingComponent(value))
    )
  }
  return ids
}

/** In another document the GUID can belong to an unrelated layer, which no instance must show. */
function isStillMissing({ graph, assignedGuidValues }: SceneNodeToKiwiContext, component: GUID) {
  const id = guidToString(component)
  return !graph.getNode(id) && !assignedGuidValues?.has(id)
}

export function namesMissingComponent(context: SceneNodeToKiwiContext, node: SceneNode): boolean {
  const component = savedMissingComponentId(node)
  return component !== undefined && isStillMissing(context, component)
}

export function missingComponentSwappedIn(
  context: SceneNodeToKiwiContext,
  nested: SceneNode
): GUID | undefined {
  const component = swappedInMissingComponent(
    getLayerOverride(context.graph, nested, 'componentId')
  )
  return component && isStillMissing(context, component) ? component : undefined
}

export function atLayerScale(node: SceneNode, saved: SymbolData): SymbolData {
  if (saved.uniformScaleFactor === undefined && node.componentScale === 1) {
    return saved
  }
  return { ...saved, uniformScaleFactor: node.componentScale }
}
