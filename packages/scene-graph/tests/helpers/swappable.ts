// Variant sets for switch tests: an instance of one variant, and its layers by name.
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { colorToFill } from '@open-pencil/scene-graph/color'
import { recordInstanceOverride } from '@open-pencil/scene-graph/instances'

export function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error('Expected a value')
  }
  return value
}

export type Layers = (graph: SceneGraph, componentId: string) => void

export function swappable(off: Layers, on: Layers, graph = new SceneGraph()) {
  const pageId = graph.getPages()[0].id
  const set = graph.createNode('COMPONENT_SET', pageId, { name: 'Switch' })
  const offVariant = graph.createNode('COMPONENT', set.id, { name: 'State=Off' })
  off(graph, offVariant.id)
  const onVariant = graph.createNode('COMPONENT', set.id, { name: 'State=On', y: 100 })
  on(graph, onVariant.id)
  const instance = must(graph.createInstance(offVariant.id, pageId, { x: 500 }))
  const child = (name: string, nth = 0) =>
    must(graph.getChildren(instance.id).filter((node) => node.name === name)[nth])
  const override = (nodeId: string, changes: Partial<SceneNode>) => {
    graph.updateNode(nodeId, changes)
    recordInstanceOverride(graph, nodeId, Object.keys(changes))
  }
  return { graph, instance, offVariant, onVariant, child, override }
}

export const fills = [colorToFill({ r: 0, g: 0, b: 0, a: 1 })]

export function rectangles(...names: string[]): Layers {
  return (graph, componentId) => {
    for (const name of names) {
      graph.createNode('RECTANGLE', componentId, { name, width: 10, height: 10 })
    }
  }
}
