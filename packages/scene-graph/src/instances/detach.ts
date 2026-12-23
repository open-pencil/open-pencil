import { componentPropertyDefinitions, unbindComponentProperties } from '../components/properties'
import type { SceneGraph } from '../graph'
import type { SceneNode } from '../types'
import { adoptCopies } from './adopt'
import { turnComponentsIntoFrames, turnCopiesIntoInstances } from './component-copies'
import { parseInstanceLayerId } from './layer-ids'
import { canHoldMainComponents } from './main-placement'
import { createInstanceOverrideState } from './overrides'

/**
 * Makes an instance's layers its own and turns it into a frame, whose layers no longer follow the
 * component's properties. Inside another instance its copies of components become instances.
 */
function detach(graph: SceneGraph, instance: SceneNode): void {
  const definitions = componentPropertyDefinitions(graph, instance)
  const insideInstance = !!instance.parentId && !canHoldMainComponents(graph, instance.parentId)
  if (insideInstance) {
    turnCopiesIntoInstances(graph, graph.getChildren(instance.id))
  }
  adoptCopies(graph, instance)
  graph.updateNode(instance.id, {
    type: 'FRAME',
    componentId: null,
    instanceOverrides: createInstanceOverrideState()
  })
  unbindComponentProperties(graph, instance.id, definitions)
  if (insideInstance) {
    turnComponentsIntoFrames(graph, instance.id)
  }
}

/**
 * Turns an instance into a frame holding its layers as layers of their own; nested instances
 * among them become instances of their own, keeping what makes them differ from their
 * components. Detaching a copy of a nested instance detaches the instances it sits in first, as
 * in Figma, which gives it a new id. Returns the frame.
 */
export function detachInstance(graph: SceneGraph, instanceId: string): SceneNode | undefined {
  const instance = graph.nodes.get(instanceId)
  if (instance?.type !== 'INSTANCE') {
    return undefined
  }
  const address = parseInstanceLayerId(instance.id)
  if (!address) {
    detach(graph, instance)
    return instance
  }
  const owner = graph.nodes.get(address.owner)
  if (owner?.type !== 'INSTANCE') {
    return undefined
  }
  // Detaching the owner leaves this copy an instance inside fewer instances, under a new id.
  detach(graph, owner)
  return detachInstance(graph, instance.id)
}
