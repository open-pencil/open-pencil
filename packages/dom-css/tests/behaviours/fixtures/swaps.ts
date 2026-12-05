import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { applyComponentPropertyValue } from '@open-pencil/scene-graph/components'

type RGB = { r: number; g: number; b: number }

const fill = (color: RGB) => [
  { type: 'SOLID' as const, color: { ...color, a: 1 }, opacity: 1, visible: true }
]

/** An icon component: a square in its color, on a background of its own when given one. */
function icon(graph: SceneGraph, name: string, color: RGB, background?: RGB) {
  const component = graph.createNode('COMPONENT', graph.getPages()[0].id, {
    name,
    width: 16,
    height: 16,
    fills: background ? fill(background) : []
  })
  graph.createNode('RECTANGLE', component.id, {
    name: 'Shape',
    width: 16,
    height: 16,
    fills: fill(color)
  })
  return component
}

/**
 * A button whose icon is an instance-swap property showing a star by default, which a boolean
 * property shows; the heart it can swap to draws on a pink background of its own.
 */
export function iconButton(graph: SceneGraph): { button: SceneNode; heart: SceneNode } {
  const star = icon(graph, 'Star', { r: 1, g: 0.8, b: 0 })
  const heart = icon(graph, 'Heart', { r: 1, g: 0, b: 0 }, { r: 1, g: 0.8, b: 0.9 })
  const button = graph.createNode('COMPONENT', graph.getPages()[0].id, {
    name: 'Icon button',
    width: 32,
    height: 32,
    layoutMode: 'HORIZONTAL',
    componentPropertyDefinitions: [
      { id: 'icon', name: 'Icon', type: 'INSTANCE_SWAP', defaultValue: star.id },
      { id: 'show', name: 'Show icon', type: 'BOOLEAN', defaultValue: 'true' }
    ]
  })
  const shown = graph.createInstance(star.id, button.id)
  if (!shown) throw new Error('No icon instance')
  graph.updateNode(shown.id, {
    componentPropertyReferences: [
      { propertyId: 'icon', field: 'INSTANCE_SWAP' },
      { propertyId: 'show', field: 'VISIBLE' }
    ]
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

/** A rating set whose On variant swaps its button's icon to a heart and whose Off keeps the star. */
export function ratingSet(): { graph: SceneGraph; set: SceneNode } {
  const graph = new SceneGraph()
  const { button, heart } = iconButton(graph)
  const definition = button.componentPropertyDefinitions.at(0)
  if (!definition) throw new Error('No swap property')
  const set = graph.createNode('COMPONENT_SET', graph.getPages()[0].id, {
    name: 'Rating',
    componentPropertyDefinitions: [
      {
        id: 'state',
        name: 'State',
        type: 'VARIANT',
        defaultValue: 'Off',
        variantOptions: ['Off', 'On']
      }
    ]
  })
  for (const state of ['Off', 'On']) {
    const variant = graph.createNode('COMPONENT', set.id, {
      name: `State=${state}`,
      componentPropertyValues: { State: state },
      width: 40,
      height: 40,
      layoutMode: 'HORIZONTAL'
    })
    const instance = graph.createInstance(button.id, variant.id)
    if (!instance) throw new Error('No button instance')
    if (state === 'On') applyComponentPropertyValue(graph, instance.id, definition, heart.id)
  }
  return { graph, set }
}
