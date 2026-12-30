import type { SceneGraph } from '../graph'
import { mapInteractionReferences } from '../interactions/references'
import type { SceneNode } from '../types'
import { adoptCopies } from './adopt'
import { copyLayerId, instanceScope, parseInstanceLayerId } from './layer-ids'
import { createInstanceOverrideState } from './overrides'

/** Makes an instance's layers its own and turns it into a frame. */
function detach(graph: SceneGraph, instance: SceneNode): ReadonlyMap<string, string> {
  // As an instance it names its component's layers; as a frame, the copies that become its own.
  const copies = mapInteractionReferences(instance.interactions, {
    target: (id) => {
      const copy = copyLayerId(graph, instanceScope(instance), { id })
      return graph.getNode(copy) ? copy : id
    }
  })
  const renames = adoptCopies(graph, instance)
  graph.updateNode(instance.id, {
    type: 'FRAME',
    componentId: null,
    interactions: mapInteractionReferences(copies, { target: (id) => renames.get(id) ?? id }),
    instanceOverrides: createInstanceOverrideState()
  })
  return renames
}

/**
 * Turns an instance into a frame holding its layers as layers of their own; nested instances
 * among them become instances of their own, keeping what makes them differ from their
 * components. Detaching a copy of a nested instance detaches the instances it sits in first, as
 * in Figma, which gives it a new id. Returns the frame.
 */
export function detachInstance(graph: SceneGraph, instanceId: string): SceneNode | undefined {
  const instance = graph.nodes.get(instanceId)
  if (instance?.type !== 'INSTANCE') return undefined
  const address = parseInstanceLayerId(instance.id)
  if (!address) {
    detach(graph, instance)
    return instance
  }
  const owner = graph.nodes.get(address.owner)
  if (owner?.type !== 'INSTANCE') return undefined
  // Detaching the owner leaves this copy an instance inside fewer instances, under a new id.
  const renames = detach(graph, owner)
  return detachInstance(graph, renames.get(instanceId) ?? instanceId)
}
