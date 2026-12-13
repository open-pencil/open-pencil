import type { SceneGraph } from '../graph'
import { setInstanceOverride } from '../instances/overrides'
import type { SceneNode } from '../types'
import type { ComponentPropertyTarget } from './properties'

/** Replace the layers a property drives, without making an inherited value a local assignment. */
export function applyInstanceSwapProperty(
  graph: SceneGraph,
  owner: SceneNode,
  targets: ComponentPropertyTarget[],
  target: SceneNode
): void {
  for (const item of targets) {
    if (item.field !== 'INSTANCE_SWAP' || item.node.type !== 'INSTANCE') continue
    graph.swapInstanceComponent(item.node.id, target.id)
    setInstanceOverride(owner.instanceOverrides, owner.id, item.node.id, 'name', target.name)
    setInstanceOverride(owner.instanceOverrides, owner.id, item.node.id, 'componentId', target.id)
    setInstanceOverride(
      owner.instanceOverrides,
      owner.id,
      item.node.id,
      'sourceComponentId',
      item.source.id
    )
    graph.updateNode(owner.id, { instanceOverrides: owner.instanceOverrides })
  }
}
