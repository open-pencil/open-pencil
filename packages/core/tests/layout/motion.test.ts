import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { animatedLayersAt } from '@open-pencil/scene-graph/motion'

import { computeAllLayouts } from '#core/layout'
import { withMotionLayout } from '#core/layout/motion'

const linear = (from: number, to: number) => ({
  operation: 'SET' as const,
  keyframes: [
    {
      time: 0,
      value: { type: 'FLOAT' as const, value: from },
      easing: { easing: 'LINEAR' as const }
    },
    { time: 1, value: { type: 'FLOAT' as const, value: to }, easing: { easing: 'LINEAR' as const } }
  ]
})

test('a sampled size layout restores is the size the layer draws at', () => {
  // The child keeps a 100 minimum width, so layout restores a narrower keyframe to 100.
  const graph = new SceneGraph()
  const row = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 400,
    height: 100,
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED'
  })
  const child = graph.createNode('RECTANGLE', row.id, {
    width: 100,
    height: 40,
    minWidth: 100,
    keyframeTracks: { width: linear(50, 50) }
  })
  computeAllLayouts(graph)
  const layers = withMotionLayout(graph, row.id, animatedLayersAt(graph, row.id, 0.5))
  expect(layers.get(child.id)?.fields.width).toBe(100)
})

test('a layer laid out among siblings keeps the room they leave it', () => {
  // A 300 px row holds a fixed 100 px layer and a filling frame, 200 px wide.
  const graph = new SceneGraph()
  const row = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 300,
    height: 100,
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED'
  })
  graph.createNode('RECTANGLE', row.id, { width: 100, height: 40 })
  const fill = graph.createNode('FRAME', row.id, {
    width: 200,
    height: 40,
    layoutGrow: 1,
    layoutMode: 'HORIZONTAL',
    keyframeTracks: { paddingLeft: linear(10, 10) }
  })
  computeAllLayouts(graph)
  expect(fill.width).toBe(200)
  const layers = withMotionLayout(graph, fill.id, animatedLayersAt(graph, fill.id, 0.5))
  expect(layers.get(fill.id)?.fields.width ?? fill.width).toBe(200)
})
