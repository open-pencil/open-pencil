import { expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'

import { reconcileVariableLayouts } from '#core/layout/variables'

function cardsWithBoundSpacing() {
  const graph = new SceneGraph()
  const tokens = graph.createCollection('Tokens')
  const compact = graph.createMode(tokens.id, 'Compact') ?? ''
  const gap = graph.createVariable('Gap', 'FLOAT', tokens.id, 12)
  gap.valuesByMode[compact] = 2
  const hug = { primaryAxisSizing: 'HUG', counterAxisSizing: 'HUG' } as const
  const list = graph.createNode('FRAME', graph.getPages()[0].id, {
    layoutMode: 'VERTICAL',
    ...hug
  })
  const card = graph.createNode('FRAME', list.id, {
    layoutMode: 'HORIZONTAL',
    ...hug,
    boundVariables: { itemSpacing: gap.id }
  })
  graph.createNode('RECTANGLE', card.id, { width: 20, height: 10 })
  graph.createNode('RECTANGLE', card.id, { width: 20, height: 10 })
  // Bound values resolved, as a document opened holds them.
  reconcileVariableLayouts(graph, { variables: [gap.id] })
  const editor = createEditor({ graph })
  editor.runLayoutForNode(list.id)
  return { editor, tokens, compact, list, card }
}

test('a mode set on a frame reflows the auto layouts it reaches, and undo restores them', () => {
  const { editor, tokens, compact, list, card } = cardsWithBoundSpacing()

  editor.updateNodeWithUndo(list.id, { variableModes: { [tokens.id]: compact } }, 'Set mode')
  expect(card.width).toBe(42)
  expect(list.width).toBe(42)

  editor.undo.undo()
  expect(card.width).toBe(52)
  expect(list.width).toBe(52)
})

test('a mode set together with another change still lays out that change', () => {
  const { editor, tokens, compact, list } = cardsWithBoundSpacing()
  const unbound = editor.graph.createNode('FRAME', list.id, {
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG'
  })
  editor.graph.createNode('RECTANGLE', unbound.id, { width: 20, height: 10 })
  editor.runLayoutForNode(unbound.id)

  editor.updateNode(unbound.id, { variableModes: { [tokens.id]: compact }, paddingLeft: 8 })

  expect(unbound.width).toBe(28)
})

test('auto layouts bound to a deleted variable reflow when its collection changes mode', () => {
  const { editor, tokens, compact, card } = cardsWithBoundSpacing()
  const gap = card.boundVariables.itemSpacing

  editor.removeVariable(gap)
  editor.setDefaultMode(tokens.id, compact)

  expect(card.width).toBe(42)
})

test('auto layouts bound to a deleted variable take the values of a duplicated mode', () => {
  const { editor, tokens, compact, card } = cardsWithBoundSpacing()

  editor.removeVariable(card.boundVariables.itemSpacing)
  const copy = editor.duplicateMode(tokens.id, compact) ?? ''
  editor.setDefaultMode(tokens.id, copy)

  expect(card.width).toBe(42)
})

test('undoing a removed mode brings back its values on a deleted variable', () => {
  const { editor, tokens, compact, card } = cardsWithBoundSpacing()
  const gap = card.boundVariables.itemSpacing

  editor.removeVariable(gap)
  editor.removeMode(tokens.id, compact)
  editor.undo.undo()

  expect(editor.graph.variables.get(gap)?.valuesByMode[compact]).toBe(2)
})

test('a mode that resizes a frame places its layers by their constraints, and undo restores them', () => {
  const graph = new SceneGraph()
  const sizes = graph.createCollection('Sizes')
  const small = graph.createMode(sizes.id, 'Small') ?? ''
  const side = graph.createVariable('Side', 'FLOAT', sizes.id, 100)
  side.valuesByMode[small] = 50
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 100,
    height: 100,
    boundVariables: { width: side.id, height: side.id }
  })
  const corner = graph.createNode('RECTANGLE', frame.id, {
    x: 80,
    y: 80,
    width: 20,
    height: 20,
    horizontalConstraint: 'MAX',
    verticalConstraint: 'MAX'
  })
  const editor = createEditor({ graph })

  try {
    editor.updateNodeWithUndo(frame.id, { variableModes: { [sizes.id]: small } }, 'Set mode')
    expect([frame.width, corner.x, corner.y]).toEqual([50, 30, 30])

    editor.undo.undo()
    expect([frame.width, corner.x, corner.y]).toEqual([100, 80, 80])
  } finally {
    editor.dispose()
  }
})
