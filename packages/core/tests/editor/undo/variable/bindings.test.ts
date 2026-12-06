import { describe, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'

function pageId(editor: ReturnType<typeof createEditor>): string {
  return editor.graph.getPages()[0].id
}

function setupColorVar(editor: ReturnType<typeof createEditor>, id: string): void {
  editor.graph.addCollection({
    id: 'col1',
    name: 'Colors',
    modes: [{ modeId: 'm1', name: 'Light' }],
    defaultModeId: 'm1',
    variableIds: []
  })
  editor.graph.addVariable({
    id,
    name: `Var ${id}`,
    type: 'COLOR',
    collectionId: 'col1',
    valuesByMode: { m1: { r: 0.5, g: 0.5, b: 0.5, a: 1 } },
    description: '',
    hiddenFromPublishing: false
  })
}

describe('variable-bindings undo resilience', () => {
  test('bindVariable undo restores previous binding when variable still exists', () => {
    const editor = createEditor()
    setupColorVar(editor, 'v1')
    setupColorVar(editor, 'v2')
    const page = pageId(editor)
    const node = editor.graph.createNode('RECTANGLE', page, {
      name: 'Rect',
      fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 }]
    })

    editor.bindVariable(node.id, 'fills/0/color', 'v1')
    expect(getNodeOrThrow(editor.graph, node.id).boundVariables['fills/0/color']).toBe('v1')

    editor.bindVariable(node.id, 'fills/0/color', 'v2')
    expect(getNodeOrThrow(editor.graph, node.id).boundVariables['fills/0/color']).toBe('v2')

    editor.undo.undo()
    expect(getNodeOrThrow(editor.graph, node.id).boundVariables['fills/0/color']).toBe('v1')
  })

  test('bindVariable undo gives the paint back the color binding replaced', () => {
    const editor = createEditor()
    setupColorVar(editor, 'v1')
    const node = editor.graph.createNode('RECTANGLE', pageId(editor), {
      name: 'Rect',
      fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, visible: true, opacity: 0.4 }]
    })

    editor.bindVariable(node.id, 'fills/0/color', 'v1')
    expect(getNodeOrThrow(editor.graph, node.id).fills[0].color.r).toBe(0.5)

    editor.undo.undo()
    const [fill] = getNodeOrThrow(editor.graph, node.id).fills
    expect([fill.color.r, fill.opacity]).toEqual([1, 0.4])
  })

  test('bindVariable undo gives back only the bound paint, keeping later changes to others', () => {
    const editor = createEditor()
    setupColorVar(editor, 'v1')
    const node = editor.graph.createNode('RECTANGLE', pageId(editor), {
      name: 'Rect',
      fills: [
        { type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, visible: true, opacity: 0.4 },
        { type: 'SOLID', color: { r: 0, g: 1, b: 0, a: 1 }, visible: true, opacity: 1 }
      ]
    })

    editor.bindVariable(node.id, 'fills/0/color', 'v1')
    // Another paint changes meanwhile, as a collaborator's edit arrives.
    const [bound, other] = getNodeOrThrow(editor.graph, node.id).fills
    editor.graph.updateNode(node.id, { fills: [bound, { ...other, opacity: 0.25 }] })

    editor.undo.undo()
    const [first, second] = getNodeOrThrow(editor.graph, node.id).fills
    expect([first.color.r, first.opacity]).toEqual([1, 0.4])
    expect(second.opacity).toBe(0.25)
  })

  test('bindVariable undo gracefully degrades when variable was deleted', () => {
    const editor = createEditor()
    setupColorVar(editor, 'v1')
    const page = pageId(editor)
    const node = editor.graph.createNode('RECTANGLE', page, {
      name: 'Rect',
      fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 }]
    })

    editor.bindVariable(node.id, 'fills/0/color', 'v1')
    expect(getNodeOrThrow(editor.graph, node.id).boundVariables['fills/0/color']).toBe('v1')

    // Delete the variable after binding — binding entry remains on the node
    editor.graph.removeVariable('v1')

    editor.undo.undo()
    // Undo should not throw — graceful degradation: binding is simply not restored
    expect(getNodeOrThrow(editor.graph, node.id).boundVariables['fills/0/color']).toBeUndefined()
  })

  test('unbindVariable undo after the variable was deleted puts the binding back as it was', () => {
    const editor = createEditor()
    setupColorVar(editor, 'v1')
    const page = pageId(editor)
    const node = editor.graph.createNode('RECTANGLE', page, {
      name: 'Rect',
      fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 }]
    })

    editor.bindVariable(node.id, 'fills/0/color', 'v1')
    editor.unbindVariable(node.id, 'fills/0/color')
    expect(getNodeOrThrow(editor.graph, node.id).boundVariables['fills/0/color']).toBeUndefined()

    // Delete the variable after unbinding — the undo inverse will try to rebind it
    editor.graph.removeVariable('v1')

    // Undo puts back the binding the layer had, as one to a variable the file lacks can be.
    editor.undo.undo()
    expect(getNodeOrThrow(editor.graph, node.id).boundVariables['fills/0/color']).toBe('v1')
  })

  test('bindVariable undo with prev binding restore when variable still exists', () => {
    const editor = createEditor()
    setupColorVar(editor, 'v1')
    const page = pageId(editor)
    const node = editor.graph.createNode('RECTANGLE', page, {
      name: 'Rect',
      fills: [
        { type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 },
        { type: 'SOLID', color: { r: 0, g: 1, b: 0, a: 1 }, visible: true, opacity: 1 }
      ]
    })

    // Pre-bind the second fill
    editor.bindVariable(node.id, 'fills/1/color', 'v1')
    expect(getNodeOrThrow(editor.graph, node.id).boundVariables['fills/1/color']).toBe('v1')

    // Bind the first fill (no previous binding)
    editor.bindVariable(node.id, 'fills/0/color', 'v1')
    expect(getNodeOrThrow(editor.graph, node.id).boundVariables['fills/0/color']).toBe('v1')

    editor.undo.undo()
    // Should restore the pre-existing binding on fills/1
    expect(getNodeOrThrow(editor.graph, node.id).boundVariables['fills/0/color']).toBeUndefined()
    expect(getNodeOrThrow(editor.graph, node.id).boundVariables['fills/1/color']).toBe('v1')
  })

  test('bindVariable redo after the variable was deleted puts the binding back as it was', () => {
    const editor = createEditor()
    setupColorVar(editor, 'v1')
    const page = pageId(editor)
    const node = editor.graph.createNode('RECTANGLE', page, {
      name: 'Rect',
      fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 }]
    })

    editor.bindVariable(node.id, 'fills/0/color', 'v1')
    editor.undo.undo()

    editor.graph.removeVariable('v1')

    editor.undo.redo()

    expect(getNodeOrThrow(editor.graph, node.id).boundVariables['fills/0/color']).toBe('v1')
  })

  test('unbindVariable redo gracefully degrades when variable was deleted', () => {
    const editor = createEditor()
    setupColorVar(editor, 'v1')
    const page = pageId(editor)
    const node = editor.graph.createNode('RECTANGLE', page, {
      name: 'Rect',
      fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, visible: true, opacity: 1 }]
    })

    editor.bindVariable(node.id, 'fills/0/color', 'v1')
    editor.unbindVariable(node.id, 'fills/0/color')
    editor.undo.undo()

    editor.graph.removeVariable('v1')

    editor.undo.redo()

    expect(getNodeOrThrow(editor.graph, node.id).boundVariables['fills/0/color']).toBeUndefined()
  })

  // A collaborator, or a script outside the undo history, changes another binding in between.
  test("binding undo leaves the layer's other bindings as they are now", () => {
    const editor = createEditor()
    editor.graph.addCollection({
      id: 'col1',
      name: 'Sizes',
      modes: [{ modeId: 'm1', name: 'Default' }],
      defaultModeId: 'm1',
      variableIds: []
    })
    editor.graph.addVariable({
      id: 'size',
      name: 'Size',
      type: 'FLOAT',
      collectionId: 'col1',
      valuesByMode: { m1: 40 },
      description: '',
      hiddenFromPublishing: false
    })
    const node = editor.graph.createNode('RECTANGLE', pageId(editor), { width: 10, height: 10 })
    // `library:1` stands for a variable of a library the file does not hold.
    editor.graph.updateNode(node.id, {
      boundVariables: { width: 'library:1', height: 'size' },
      variableBindingScales: { width: 1, height: 1 }
    })

    editor.unbindVariable(node.id, 'height')
    editor.graph.unbindVariable(node.id, 'width')
    editor.undo.undo()

    const { boundVariables, variableBindingScales } = getNodeOrThrow(editor.graph, node.id)
    expect({ boundVariables, variableBindingScales }).toEqual({
      boundVariables: { height: 'size' },
      variableBindingScales: { height: 1 }
    })
  })

  test('binding undo keeps the claim an instance holds on a binding removed since', () => {
    const editor = createEditor()
    const { graph } = editor
    const sizes = graph.createCollection('Sizes')
    const size = graph.createVariable('Size', 'FLOAT', sizes.id, 40)
    const card = graph.createNode('COMPONENT', pageId(editor))
    graph.createNode('RECTANGLE', card.id, {
      width: 40,
      height: 40,
      boundVariables: { width: size.id, height: size.id },
      variableBindingScales: { width: 1, height: 1 }
    })
    const placed = graph.createInstance(card.id, pageId(editor))
    if (!placed) throw new Error('No instance')
    const layer = getNodeOrThrow(graph, placed.childIds[0])

    editor.unbindVariable(layer.id, 'height')
    graph.unbindVariable(layer.id, 'width')
    editor.undo.undo()
    graph.syncInstances(card.id)

    expect(getNodeOrThrow(graph, layer.id).boundVariables).toEqual({ height: size.id })
  })
})
