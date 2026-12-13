import { expect, test } from 'bun:test'

import { applyDocumentPaintBindings } from '#fig/document/bindings/paint'

import { SceneGraph, type Fill } from '@open-pencil/scene-graph'
import { createDefaultSourceMetadata } from '@open-pencil/scene-graph/node-defaults'

const red = { r: 1, g: 0, b: 0, a: 1 }
const blue = { r: 0, g: 0, b: 1, a: 1 }
const fill: Fill = { type: 'SOLID', color: red, opacity: 1, visible: true, blendMode: 'NORMAL' }

function setup() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const palette = graph.createCollection('Palette')
  const dark = graph.createMode(palette.id, 'Dark')
  if (!dark) throw new Error('Missing Dark mode')
  const color = graph.createVariable('Primary', 'COLOR', palette.id, red)
  color.valuesByMode[dark] = { ...blue, a: 0.5 }
  const style = graph.createNode('RECTANGLE', page.id, {
    sharedStyleType: 'FILL',
    source: { ...createDefaultSourceMetadata(), id: 'style:ink' },
    fills: [structuredClone(fill)],
    boundVariables: { 'fills/0/color': color.id }
  })
  const parent = graph.createNode('FRAME', page.id)
  const node = graph.createNode('RECTANGLE', parent.id, {
    fillStyleId: 'style:ink',
    strokeStyleId: 'style:ink',
    fills: [structuredClone(fill)],
    strokes: [{ ...structuredClone(fill), weight: 1, align: 'CENTER' }],
    boundVariables: { 'fills/0/color': color.id, 'strokes/0/color': color.id }
  })
  return { graph, parent, node, style, color, modes: { [palette.id]: dark } }
}

for (const inherited of [false, true]) {
  test(`styled paints take the placement's ${inherited ? 'inherited' : 'own'} mode`, () => {
    const { graph, node, parent, style, modes } = setup()
    graph.updateNode(inherited ? parent.id : node.id, { variableModes: modes })
    applyDocumentPaintBindings(graph, [style, node])
    expect(node.fills[0]).toMatchObject({ color: blue, opacity: 0.5 })
    expect(node.strokes[0]).toMatchObject({ color: blue, opacity: 0.5, weight: 1 })
    expect(node.fillStyleId).toBe('style:ink')
    expect(node.strokeStyleId).toBe('style:ink')
    expect(style.fills[0]).toEqual(fill)
  })
}

test('same mode keeps an edited saved paint, including opacity', () => {
  const { graph, node, style } = setup()
  const edited = { ...fill, color: blue, opacity: 0.25 }
  graph.updateNode(node.id, { fills: [edited] })
  applyDocumentPaintBindings(graph, [style, node])
  expect(node.fills[0]).toEqual(edited)
})

test('a missing style and an unrelated binding do not force a saved paint', () => {
  const { graph, node, style, modes } = setup()
  graph.updateNode(style.id, { boundVariables: {} })
  graph.updateNode(node.id, { variableModes: modes, strokeStyleId: 'missing' })
  applyDocumentPaintBindings(graph, [node])
  expect(node.fills[0]).toEqual(fill)
  expect(node.strokes[0].color).toEqual(red)
})
