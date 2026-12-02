import type { SceneGraph } from '../graph'
import type { SceneNode } from '../types'
import { copyLayerId, instanceScope } from './layer-ids'

/**
 * Walks an instance's layers beside the component layers they copy, each copy found by its id.
 * `visit` returns whether to continue into that pair's children. A swapped nested instance's
 * layers copy another component's, so the walk does not reach them.
 */
export function walkInstanceSources(
  graph: SceneGraph,
  instance: SceneNode,
  visit: (source: SceneNode, target: SceneNode) => boolean
): void {
  if (instance.type !== 'INSTANCE' || !instance.componentId) return
  const component = graph.getNode(instance.componentId)
  if (!component) return
  const scope = instanceScope(instance)
  const walk = (sourceParent: SceneNode): void => {
    for (const source of graph.getChildren(sourceParent.id)) {
      const target = graph.getNode(copyLayerId(scope, source))
      if (target && visit(source, target)) walk(source)
    }
  }
  walk(component)
}
