import { afterEach, describe, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { computeAllLayouts, setTextMeasurer } from '@open-pencil/core/layout'
import { SceneGraph, type SceneNode, type TextAutoResize } from '@open-pencil/scene-graph'
import { layoutSizing } from '@open-pencil/scene-graph/layout'

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) {
    editor.dispose()
  }
})

function tracked(editor: Editor): Editor {
  editors.push(editor)
  return editor
}

function setup() {
  const graph = new SceneGraph()
  const collection = graph.createCollection('Sizes')
  const size = graph.createVariable('Card width', 'FLOAT', collection.id, 120)
  const row = graph.createNode('FRAME', graph.getPages()[0].id, {
    name: 'Row',
    width: 400,
    height: 100,
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED'
  })
  const card = graph.createNode('FRAME', row.id, {
    name: 'Card',
    width: 50,
    height: 50,
    layoutGrow: 1,
    layoutAlignSelf: 'STRETCH'
  })
  const editor = tracked(createEditor({ graph }))
  computeAllLayouts(graph, graph.getPages()[0].id)
  return { graph, collection, size, card, editor }
}

describe('binding a filling width in the editor', () => {
  test('lays the layer out at the bound value', () => {
    const { graph, size, card, editor } = setup()
    expect(card.width).toBe(400)

    editor.bindVariable(card.id, 'width', size.id)

    expect(layoutSizing(graph, card, 'HORIZONTAL')).toBe('FIXED')
    expect(card.width).toBe(120)
  })

  test('follows a new value of the variable', () => {
    const { collection, size, card, editor } = setup()
    editor.bindVariable(card.id, 'width', size.id)

    editor.updateVariableValue(size.id, collection.defaultModeId, 200)

    expect(card.width).toBe(200)
  })

  test('one undo gives back the fill and the width it had', () => {
    const { graph, size, card, editor } = setup()
    editor.bindVariable(card.id, 'width', size.id)

    editor.undo.undo()

    expect(card.boundVariables.width).toBeUndefined()
    expect(layoutSizing(graph, card, 'HORIZONTAL')).toBe('FILL')
    expect(card.width).toBe(400)
  })

  test('unbinding keeps the bound width, fixed', () => {
    const { graph, size, card, editor } = setup()
    editor.bindVariable(card.id, 'width', size.id)

    editor.unbindVariable(card.id, 'width')

    expect(layoutSizing(graph, card, 'HORIZONTAL')).toBe('FIXED')
    expect(card.width).toBe(120)
  })
})

const CHARACTER_WIDTH = 10
const LINE_HEIGHT = 20

function wrappedTextSize(node: SceneNode) {
  const width =
    node.textAutoResize === 'WIDTH_AND_HEIGHT' ? node.text.length * CHARACTER_WIDTH : node.width
  const lines = Math.ceil((node.text.length * CHARACTER_WIDTH) / width)
  return { width, height: node.textAutoResize === 'NONE' ? node.height : lines * LINE_HEIGHT }
}

function textIn(
  textAutoResize: TextAutoResize,
  place: (graph: SceneGraph) => { parentId: string; fields?: Partial<SceneNode> }
) {
  setTextMeasurer(wrappedTextSize)
  const graph = new SceneGraph()
  const collection = graph.createCollection('Sizes')
  const size = graph.createVariable('Label size', 'FLOAT', collection.id, 120)
  const { parentId, fields } = place(graph)
  const label = graph.createNode('TEXT', parentId, {
    name: 'Label',
    text: 'abc',
    width: 80,
    height: LINE_HEIGHT,
    textAutoResize,
    ...fields
  })
  return { size, label, editor: tracked(createEditor({ graph })) }
}

function freeText(textAutoResize: TextAutoResize) {
  return textIn(textAutoResize, (graph) => ({ parentId: graph.getPages()[0].id }))
}

function textInRow(fields: Partial<SceneNode>) {
  return textIn('HEIGHT', (graph) => {
    const row = graph.createNode('FRAME', graph.getPages()[0].id, {
      name: 'Row',
      width: 400,
      height: 100,
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'FIXED',
      counterAxisSizing: 'FIXED'
    })
    return { parentId: row.id, fields }
  })
}

describe('binding a size of text outside auto layout', () => {
  afterEach(() => {
    setTextMeasurer(null)
  })

  test('auto width text keeps the bound width and wraps longer text', () => {
    const { size, label, editor } = freeText('WIDTH_AND_HEIGHT')

    editor.bindVariable(label.id, 'width', size.id)
    editor.updateNode(label.id, { text: 'a'.repeat(30) })

    expect(label.textAutoResize).toBe('HEIGHT')
    expect([label.width, label.height]).toEqual([120, 3 * LINE_HEIGHT])
  })

  test('auto width text stops resizing when its height binds', () => {
    const { size, label, editor } = freeText('WIDTH_AND_HEIGHT')

    editor.bindVariable(label.id, 'height', size.id)
    editor.updateNode(label.id, { text: 'a'.repeat(30) })

    expect(label.textAutoResize).toBe('NONE')
    expect(label.height).toBe(120)
  })

  test('auto height text keeps the bound height', () => {
    const { size, label, editor } = freeText('HEIGHT')

    editor.bindVariable(label.id, 'height', size.id)
    editor.updateNode(label.id, { text: 'a'.repeat(30) })

    expect(label.textAutoResize).toBe('NONE')
    expect(label.height).toBe(120)
  })

  test('auto height text keeps growing when its width binds', () => {
    const { size, label, editor } = freeText('HEIGHT')

    editor.bindVariable(label.id, 'width', size.id)
    editor.updateNode(label.id, { text: 'a'.repeat(30) })

    expect(label.textAutoResize).toBe('HEIGHT')
    expect([label.width, label.height]).toEqual([120, 3 * LINE_HEIGHT])
  })
})

describe('binding the width of auto height text in a row', () => {
  afterEach(() => {
    setTextMeasurer(null)
  })

  test('placed absolutely, it keeps growing with longer text', () => {
    const { size, label, editor } = textInRow({ layoutPositioning: 'ABSOLUTE' })

    editor.bindVariable(label.id, 'width', size.id)
    editor.updateNode(label.id, { text: 'a'.repeat(30) })

    expect(label.textAutoResize).toBe('HEIGHT')
    expect([label.width, label.height]).toEqual([120, 3 * LINE_HEIGHT])
  })

  test('stretched across the row, it keeps auto height', () => {
    const { size, label, editor } = textInRow({ layoutAlignSelf: 'STRETCH' })

    editor.bindVariable(label.id, 'width', size.id)

    expect(label.textAutoResize).toBe('HEIGHT')
    expect(label.width).toBe(120)
  })
})
