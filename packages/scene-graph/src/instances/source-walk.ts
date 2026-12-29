import type { SceneGraph } from '../graph'
import { ownsSlotContent } from '../slots/frames'
import type { SceneNode } from '../types'
import { copyLayerId, instanceScope } from './layer-ids'

/**
 * Walks an instance's layers beside the component layers they copy, each copy found by its id.
 * `visit` returns whether to continue into that pair's children. A swapped nested instance's
 * layers copy another component's, so the walk does not reach them, and neither does it enter a
 * slot whose content the instance owns: those layers keep their ids but follow nothing.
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
  const walk = (sourceParent: SceneNode, targetParent: SceneNode): void => {
    for (const source of graph.getChildren(sourceParent.id)) {
      const target = graph.getNode(copyLayerId(graph, scope, source))
      // A copy stands under the copy of its layer's parent. One elsewhere has the id of a layer
      // that moved in the component since the instance last synced, such as content the
      // instance claimed from a slot, which follows nothing.
      if (target?.parentId !== targetParent.id) continue
      if (visit(source, target) && !ownsSlotContent(graph, target)) walk(source, target)
    }
  }
  walk(component, instance)
}
