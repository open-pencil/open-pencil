import type { SceneGraph } from '../graph'
import { canCreateInstance } from '../instances/cycles'
import { setInstanceOverride } from '../instances/overrides'
import type { SceneNode } from '../types'
import type { ComponentPropertyTarget } from './properties'

/** Replace the layers a property drives, without making an inherited value a local assignment. */
export function applyInstanceSwapProperty(
  graph: SceneGraph,
  owner: SceneNode,
  targets: ComponentPropertyTarget[],
  target: SceneNode
): boolean {
  const layers = targets.filter(
    ({ field, node }) => field === 'INSTANCE_SWAP' && node.type === 'INSTANCE'
  )
  // Refuse the whole property before changing any of the layers it drives.
  if (
    layers.some(({ node }) => node.parentId && !canCreateInstance(graph, target.id, node.parentId))
  )
    return false
  for (const item of layers) {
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
  return true
}
