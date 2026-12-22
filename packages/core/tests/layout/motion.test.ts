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
  const layers = withMotionLayout(graph, [row.id], animatedLayersAt(graph, row.id, 0.5))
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
  const layers = withMotionLayout(graph, [fill.id], animatedLayersAt(graph, fill.id, 0.5))
  expect(layers.get(fill.id)?.fields.width ?? fill.width).toBe(200)
})

test('an imported instance lays its children out again as its padding animates', () => {
  // A load keeps an imported instance's saved layout; its keyframes still move its children.
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const instance = graph.createNode('INSTANCE', page.id, {
    width: 200,
    height: 40,
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED',
    source: { ...page.source, format: 'fig', id: '1:1' },
    keyframeTracks: { paddingLeft: linear(20, 20) }
  })
  const child = graph.createNode('RECTANGLE', instance.id, { width: 40, height: 40 })
  const layers = withMotionLayout(graph, [instance.id], animatedLayersAt(graph, instance.id, 0.5))
  expect(layers.get(child.id)?.fields.x).toBe(20)
  expect(child.x).toBe(0)
})

test('the auto layouts around a layer report where its growth moves them', () => {
  // A 400 px row centres a hugging frame that holds the layer, whose padding grows it by 20.
  const graph = new SceneGraph()
  const outer = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 400,
    height: 40,
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED',
    primaryAxisAlign: 'CENTER'
  })
  const holder = graph.createNode('FRAME', outer.id, {
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG'
  })
  const layer = graph.createNode('FRAME', holder.id, {
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG',
    keyframeTracks: { paddingLeft: linear(20, 20) }
  })
  graph.createNode('RECTANGLE', layer.id, { width: 40, height: 40 })
  computeAllLayouts(graph)
  expect(holder.x).toBe(180)
  const layers = withMotionLayout(graph, [layer.id], animatedLayersAt(graph, layer.id, 0.5))
  expect(layers.get(holder.id)?.fields.x).toBe(170)
})

test('a reveal inside a free frame leaves the surrounding manual in its saved layout', () => {
  const graph = new SceneGraph()
  const section = graph.createNode('SECTION', graph.getPages()[0].id)
  const manual = graph.createNode('FRAME', section.id, { layoutMode: 'VERTICAL' })
  const heading = graph.createNode('RECTANGLE', manual.id, { y: 13 })
  const chart = graph.createNode('FRAME', manual.id)
  const mask = graph.createNode('FRAME', chart.id, {
    width: 100,
    clipsContent: true,
    keyframeTracks: { width: linear(0, 100) }
  })
  graph.createNode('VECTOR', mask.id)
  const layers = withMotionLayout(graph, [section.id], animatedLayersAt(graph, section.id, 0.5))
  expect(layers.get(mask.id)?.fields.width).toBe(50)
  expect(layers.has(heading.id)).toBe(false)
  expect(layers.size).toBe(1)
  expect(mask.width).toBe(100)
})

test('tracks sharing a row inside a free frame move their unanimated sibling together', () => {
  const graph = new SceneGraph()
  const root = graph.createNode('FRAME', graph.getPages()[0].id)
  const row = graph.createNode('FRAME', root.id, { layoutMode: 'HORIZONTAL' })
  for (const width of [20, 40]) {
    graph.createNode('RECTANGLE', row.id, { keyframeTracks: { width: linear(0, width) } })
  }
  const end = graph.createNode('RECTANGLE', row.id)
  const layers = withMotionLayout(graph, [root.id], animatedLayersAt(graph, root.id, 0.5))
  expect(layers.get(end.id)?.fields.x).toBe(30)
})

test('a layer sized freely inside a frame laid out again keeps its sampled size', () => {
  // The frame's width reaches its layout; the rectangle's moves nothing else.
  const graph = new SceneGraph()
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 300,
    height: 100,
    keyframeTracks: { width: linear(400, 400) }
  })
  const box = graph.createNode('RECTANGLE', frame.id, {
    width: 100,
    height: 40,
    keyframeTracks: { width: linear(200, 200) }
  })
  computeAllLayouts(graph)
  const layers = withMotionLayout(graph, [frame.id], animatedLayersAt(graph, frame.id, 0.5))
  expect(layers.get(box.id)?.fields.width).toBe(200)
})
