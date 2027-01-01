import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { solid } from '@open-pencil/test-support/paints'

/** The fills the fixtures draw with: off and on, hovered, white, and an error red. */
export const COLORS = {
  off: [solid(0.8, 0.84, 0.88)],
  on: [solid(0.31, 0.27, 0.9)],
  hover: [solid(0.72, 0.77, 0.84)],
  white: [solid(1, 1, 1)],
  error: [solid(0.86, 0.15, 0.15)]
}

/**
 * Adds a text property to a component or set's definitions, returning the fixture with the
 * set as the graph now holds it.
 */
export function withTextProperty(
  graph: SceneGraph,
  set: SceneNode,
  property: { id: string; name: string; defaultValue: string }
) {
  graph.updateNode(set.id, {
    componentPropertyDefinitions: [
      ...set.componentPropertyDefinitions,
      { ...property, type: 'TEXT' }
    ]
  })
  return { graph, set: graph.getNode(set.id) ?? set }
}

export function withBlendedShadow<T extends { graph: SceneGraph }>(fixture: T, name: string): T {
  const layers = [...fixture.graph.getAllNodes()].filter((node) => node.name === name)
  if (layers.length === 0) {
    throw new Error(`Expected a layer named ${name}`)
  }
  for (const layer of layers) {
    fixture.graph.updateNode(layer.id, {
      effects: [
        {
          type: 'DROP_SHADOW',
          radius: 4,
          spread: 0,
          offset: { x: 0, y: 2 },
          color: { r: 0, g: 0, b: 0, a: 0.3 },
          visible: true,
          blendMode: 'MULTIPLY'
        }
      ]
    })
  }
  return fixture
}
