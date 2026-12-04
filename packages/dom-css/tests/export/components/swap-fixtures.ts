import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { applyComponentPropertyValue } from '@open-pencil/scene-graph/components'

/** An icon component: a square in its color. */
function icon(graph: SceneGraph, name: string, color: { r: number; g: number; b: number }) {
  const component = graph.createNode('COMPONENT', graph.getPages()[0].id, {
    name,
    width: 16,
    height: 16
  })
  graph.createNode('RECTANGLE', component.id, {
    name: 'Shape',
    width: 16,
    height: 16,
    fills: [{ type: 'SOLID', color: { ...color, a: 1 }, opacity: 1, visible: true }]
  })
  return component
}

/** A button whose icon is an instance-swap property showing a star by default. */
export function iconButton(graph: SceneGraph): { button: SceneNode; heart: SceneNode } {
  const star = icon(graph, 'Star', { r: 1, g: 0.8, b: 0 })
  const heart = icon(graph, 'Heart', { r: 1, g: 0, b: 0 })
  const button = graph.createNode('COMPONENT', graph.getPages()[0].id, {
    name: 'Icon button',
    width: 32,
    height: 32,
    layoutMode: 'HORIZONTAL',
    componentPropertyDefinitions: [
      { id: 'icon', name: 'Icon', type: 'INSTANCE_SWAP', defaultValue: star.id }
    ]
  })
  const shown = graph.createInstance(star.id, button.id)
  if (!shown) throw new Error('No icon instance')
  graph.updateNode(shown.id, {
    componentPropertyReferences: [{ propertyId: 'icon', field: 'INSTANCE_SWAP' }]
  })
  return { button, heart }
}

/** A toolbar of two icon buttons, the first swapped to a heart. */
export function iconToolbar(): { graph: SceneGraph; toolbar: SceneNode } {
  const graph = new SceneGraph()
  const { button, heart } = iconButton(graph)
  const toolbar = graph.createNode('FRAME', graph.getPages()[0].id, {
    name: 'Toolbar',
    width: 120,
    height: 40,
    layoutMode: 'HORIZONTAL',
    itemSpacing: 8
  })
  const swapped = graph.createInstance(button.id, toolbar.id)
  const plain = graph.createInstance(button.id, toolbar.id)
  const definition = button.componentPropertyDefinitions.at(0)
  if (!swapped || !plain || !definition) throw new Error('No instances')
  applyComponentPropertyValue(graph, swapped.id, definition, heart.id)
  return { graph, toolbar }
}
