import { afterEach, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import { createEditor, type Editor } from '#core/editor'

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) {
    editor.dispose()
  }
})

function sizeSet() {
  const editor = createEditor()
  editors.push(editor)
  const { graph } = editor
  const set = graph.createNode('COMPONENT_SET', editor.state.currentPageId, {
    name: 'Button',
    componentPropertyDefinitions: [
      { id: 'prop:size', name: 'Size', type: 'VARIANT', defaultValue: 'Small' }
    ]
  })
  const place = (name: string, size: string, x: number, y: number) =>
    graph.createNode('COMPONENT', set.id, {
      name,
      x,
      y,
      width: 50,
      height: 50,
      componentPropertyValues: { Size: size }
    })
  return { editor, graph, set, place }
}

function largeBelowTwoSmallsLowerOnTheLeft() {
  const { editor, graph, set, place } = sizeSet()
  const large = place('Large', 'Large', 0, 200)
  place('Higher right', 'Small', 100, 0)
  place('Lower left', 'Small', 0, 10)
  return { editor, graph, set, large }
}

test('of variants with the same values, the lookup finds the default one', () => {
  const { editor, set } = largeBelowTwoSmallsLowerOnTheLeft()
  expect(editor.getDefaultVariantForComponentSet(set.id)?.name).toBe('Lower left')
  expect(editor.findVariantByValues(set.id, { Size: 'Small' })?.name).toBe('Lower left')
})

test('switching to values two variants share lands on the default one', () => {
  const { editor, graph, large } = largeBelowTwoSmallsLowerOnTheLeft()
  const instance = expectDefined(graph.createInstance(large.id, editor.state.currentPageId))
  editor.switchInstanceVariant(instance.id, 'Size', 'Small')
  expect(graph.getNode(graph.getNode(instance.id)?.componentId ?? '')?.name).toBe('Lower left')
})

test('in a diagonal of overlapping rows, the lookup still finds the default one', () => {
  const { editor, set, place } = sizeSet()
  place('A1', 'A', 100, 0)
  place('B', 'B', 50, 40)
  place('A2', 'A', 0, 80)
  const defaultName = editor.getDefaultVariantForComponentSet(set.id)?.name
  expect(defaultName).toBe('A2')
  expect(editor.findVariantByValues(set.id, { Size: 'A' })?.name).toBe(defaultName)
})

test('of variants at the winning place, the first in layer order is the default one', () => {
  const { editor, set, place } = sizeSet()
  place('A', 'Small', 100, 0)
  place('B', 'Small', 50, 40)
  place('C', 'Small', 0, 80)
  place('Z', 'Small', 100, 0)
  expect(editor.getDefaultVariantForComponentSet(set.id)?.name).toBe('A')
  expect(editor.findVariantByValues(set.id, { Size: 'Small' })?.name).toBe('A')
})
