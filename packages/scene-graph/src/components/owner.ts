import { uniqBy } from 'es-toolkit/array'

import type { SceneGraph } from '../graph'
import type { SceneNode } from '../types'

/**
 * The component that defines a main component's properties: its set when it is a variant,
 * since variants own no properties of their own (desktop 126), else the component itself.
 */
export function propertyOwner(graph: SceneGraph, component: SceneNode): SceneNode {
  const parent = component.parentId ? graph.getNode(component.parentId) : undefined
  return component.type === 'COMPONENT' && parent?.type === 'COMPONENT_SET' ? parent : component
}

/** A variant leaving its set takes the set's properties along, all but the variant ones, as in Figma. */
export function leavingSetChanges(graph: SceneGraph, component: SceneNode): Partial<SceneNode> {
  const owner = propertyOwner(graph, component)
  if (owner === component) {
    return {}
  }
  const shared = owner.componentPropertyDefinitions.filter(({ type }) => type !== 'VARIANT')
  return {
    componentPropertyDefinitions: uniqBy(
      [...shared, ...component.componentPropertyDefinitions],
      ({ id }) => id
    )
  }
}
