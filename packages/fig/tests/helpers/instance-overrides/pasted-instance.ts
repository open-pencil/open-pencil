import { materializeFigFragment } from '@open-pencil/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

/** Records read as a paste reads them, with the layers of a component and of its instance. */
export function pastedInstance(
  changes: readonly NodeChange[],
  componentId: string,
  instanceId: string
): { graph: SceneGraph; component: SceneNode; instance: SceneNode } {
  const { graph, sources } = materializeFigFragment(changes)
  const layer = (id: string) => expectDefined(graph.getNode(expectDefined(sources.get(id))))
  return { graph, component: layer(componentId), instance: layer(instanceId) }
}
