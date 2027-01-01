import { componentPropertyDefinitions, unbindComponentProperties } from '../components/properties'
import type { SceneGraph } from '../graph'
import { mapInteractionReferences } from '../interactions/references'
import type { SceneNode } from '../types'
import { adoptCopies } from './adopt'
import { turnCopiesIntoFrames, turnCopiesIntoInstances } from './component-copies'
import { copyLayerId, instanceScope, parseInstanceLayerId } from './layer-ids'
import { canHoldMainComponents } from './main-placement'
import { createInstanceOverrideState } from './overrides'
import { trackRenames } from './renames'

/**
 * Makes an instance's layers its own and turns it into a frame, whose layers no longer follow the
 * component's properties. Inside another instance its copies of components become instances.
 */
function detach(graph: SceneGraph, instance: SceneNode): void {
  const definitions = componentPropertyDefinitions(graph, instance)
  const insideInstance = !!instance.parentId && !canHoldMainComponents(graph, instance.parentId)
  // As an instance it names its component's layers; as a frame, the copies that become its own.
  const copies = mapInteractionReferences(instance.interactions, {
    target: (id) => {
      const copy = copyLayerId(graph, instanceScope(instance), { id })
      return graph.getNode(copy) ? copy : id
    }
  })
  let following: readonly SceneNode[] = []
  const { currentId } = trackRenames(graph, () => {
    if (insideInstance) {
      following = turnCopiesIntoInstances(graph, graph.getChildren(instance.id))
      turnCopiesIntoFrames(graph, instance.childIds)
    }
    adoptCopies(graph, instance)
  })
  graph.updateNode(instance.id, {
    type: 'FRAME',
    componentId: null,
    interactions: mapInteractionReferences(copies, { target: currentId }),
    instanceOverrides: createInstanceOverrideState()
  })
  unbindComponentProperties(graph, instance.id, definitions)
  for (const { id } of following) {
    graph.syncInstance(id)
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
