import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'

import { layerLocation } from '@/app/editor/design-check/location'

describe('layer location', () => {
  test('names the nearest two containers below the page, outermost first', () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0].id
    const screen = graph.createNode('FRAME', pageId, { name: 'Screen' })
    const set = graph.createNode('COMPONENT_SET', screen.id, { name: 'Stepper' })
    const variant = graph.createNode('COMPONENT', set.id, { name: 'State=Disabled' })
    const text = graph.createNode('TEXT', variant.id, { name: '5', text: '5' })

    expect(layerLocation(graph, text.id)).toBe('Stepper / State=Disabled')
    expect(layerLocation(graph, variant.id)).toBe('Screen / Stepper')
    expect(layerLocation(graph, set.id)).toBe('Screen')
  })

  test('is empty for a layer right on its page or one the document lost', () => {
    const graph = new SceneGraph()
    const frame = graph.createNode('FRAME', graph.getPages()[0].id, { name: 'Card' })

    expect(layerLocation(graph, frame.id)).toBeNull()
    expect(layerLocation(graph, 'missing')).toBeNull()
  })
})
