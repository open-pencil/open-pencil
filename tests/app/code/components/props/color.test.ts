import { expect, test } from 'bun:test'

import { makeSceneGraph } from '@open-pencil/test-support/scene'

import {
  colorPropVariables,
  shownColorProp,
  variableColorPropValue
} from '@/app/code/components/props/color'

const BRAND = { r: 1, g: 0, b: 0, a: 1 }

function document() {
  const graph = makeSceneGraph()
  const theme = graph.createCollection('Theme')
  const brand = graph.createVariable('Brand', 'COLOR', theme.id, BRAND)
  graph.createVariable('Gap', 'FLOAT', theme.id, 8)
  const layer = graph.createNode('FRAME', graph.getPages()[0].id, {})
  return { graph, brand, layer }
}

test('a colour prop lists the colour variables of its document', () => {
  const { graph, brand, layer } = document()

  expect(colorPropVariables(graph, layer.id)).toEqual([
    { id: brand.id, name: 'Brand', collection: 'Theme', color: BRAND }
  ])
})

test('a component takes a variable as its custom property, then its colour now', () => {
  const { graph, brand, layer } = document()

  expect(variableColorPropValue(graph, layer.id, brand.id)).toBe('var(--color-brand, #FF0000)')
  expect(variableColorPropValue(graph, layer.id, 'none')).toBeUndefined()
})

test('a colour prop shows the variable it names as the document has it now', () => {
  const { graph, brand, layer } = document()

  // What the value fell back to when it was picked is not what the variable is now.
  expect(shownColorProp(graph, layer.id, 'var(--color-brand, #00FF00)')).toEqual({
    color: BRAND,
    variableId: brand.id
  })
  expect(shownColorProp(graph, layer.id, 'var(--primary, #00FF00)')).toEqual({
    color: { r: 0, g: 1, b: 0, a: 1 }
  })
  expect(shownColorProp(graph, layer.id, '#0000ff')).toEqual({ color: { r: 0, g: 0, b: 1, a: 1 } })
  expect(shownColorProp(graph, layer.id, undefined)).toEqual({ color: { r: 0, g: 0, b: 0, a: 1 } })
})
