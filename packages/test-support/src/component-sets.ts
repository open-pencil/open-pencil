import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { withBehaviour, type Behaviour } from '@open-pencil/scene-graph/behaviours'

/**
 * A component set whose variants are built by `draw` for each combination of `axes`, but those
 * `skip` names. Each axis is a variant property whose ID is its name in lower case.
 */
export function componentSet(
  name: string,
  axes: Record<string, string[]>,
  behaviour: Behaviour,
  draw: (graph: SceneGraph, variant: string, values: Record<string, string>) => void,
  skip: (values: Record<string, string>) => boolean = () => false,
  graph = new SceneGraph()
) {
  const pageId = graph.getPages()[0].id
  const set = graph.createNode('COMPONENT_SET', pageId, {
    name,
    componentPropertyDefinitions: Object.entries(axes).map(([axis, options]) => ({
      id: axis.toLowerCase(),
      name: axis,
      type: 'VARIANT' as const,
      defaultValue: options[0] ?? '',
      variantOptions: options
    }))
  })
  const combos = Object.entries(axes).reduce<Record<string, string>[]>(
    (all, [axis, options]) =>
      all.flatMap((combo) => options.map((value) => ({ ...combo, [axis]: value }))),
    [{}]
  )
  for (const values of combos) {
    if (skip(values)) continue
    const variant = graph.createNode('COMPONENT', set.id, {
      name: Object.entries(values)
        .map(([axis, value]) => `${axis}=${value}`)
        .join(', '),
      componentPropertyValues: values,
      width: 40,
      height: 22
    })
    draw(graph, variant.id, values)
  }
  graph.updateNode(set.id, { pluginData: withBehaviour(set, behaviour) })
  return { graph, set: graph.getNode(set.id) ?? set }
}

/** A layer reference that puts it in the slot `propertyId`. */
export const slot = (propertyId: string) => [{ propertyId, field: 'SLOT_CONTENT' as const }]

/** A standalone component with a behaviour, its layers drawn by `draw`. */
export function standalone(
  name: string,
  behaviour: Behaviour,
  draw: (graph: SceneGraph, component: SceneNode) => void,
  size: { width: number; height: number }
) {
  const graph = new SceneGraph()
  const component = graph.createNode('COMPONENT', graph.getPages()[0].id, { name, ...size })
  draw(graph, component)
  graph.updateNode(component.id, { pluginData: withBehaviour(component, behaviour) })
  return { graph, set: graph.getNode(component.id) ?? component }
}
