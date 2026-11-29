import { afterEach, describe, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import type { Fill } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

const cleanups: (() => void)[] = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

const RED: Fill = {
  type: 'SOLID',
  color: { r: 1, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true
}

/** An editor editing "Hello world" with "world" selected. */
async function editingWorld() {
  const ck = await getCanvasKit()
  const surface = expectDefined(ck.MakeSurface(200, 200), 'surface')
  const renderer = new SkiaRenderer(ck, surface)
  const editor = createEditor()
  editor.setCanvasKit(ck, renderer)
  await renderer.loadFonts()
  cleanups.push(() => {
    editor.dispose()
    renderer.destroy()
  })
  const page = editor.state.currentPageId
  const text = editor.graph.createNode('TEXT', page, {
    text: 'Hello world',
    width: 200,
    height: 20
  })
  editor.startTextEditing(text.id)
  const state = expectDefined(editor.textEditor?.state, 'text editor state')
  state.selectionAnchor = 6
  state.cursor = 11
  const node = () => expectDefined(editor.graph.getNode(text.id), 'text')
  return { editor, id: text.id, node }
}

describe('panel edits while text is edited', () => {
  test('fill the selected characters, not the layer, and undo the fill', async () => {
    const { editor, id, node } = await editingWorld()
    const layerFills = node().fills

    editor.updateNodeWithUndo(id, { fills: [RED] }, 'Change fill')

    expect(node().fills).toEqual(layerFills)
    expect(node().styleRuns).toEqual([{ start: 6, length: 5, style: { fills: [RED] } }])
    expect(editor.getTextSelectionStyle(node())?.fills).toEqual([RED])

    editor.undoAction()
    expect(node().styleRuns).toEqual([])
  })

  test('applying a color variable while characters are selected colors only the selection, not the layer', async () => {
    const { editor, id, node } = await editingWorld()
    const layerFills = node().fills
    const colors = editor.graph.createCollection('Colors')
    const brand = editor.graph.createVariable('brand', 'COLOR', colors.id, {
      r: 0.2,
      g: 0.6,
      b: 0.9,
      a: 0.5
    })

    editor.bindVariable(id, 'fills/0/color', brand.id)

    expect(node().fills).toEqual(layerFills)
    expect(node().boundVariables['fills/0/color']).toBeUndefined()
    expect(node().styleRuns).toEqual([
      {
        start: 6,
        length: 5,
        style: {
          fills: [
            {
              ...layerFills[0],
              color: { r: 0.2, g: 0.6, b: 0.9, a: 1 },
              opacity: 0.5
            }
          ],
          boundVariables: { 'fills/0/color': brand.id }
        }
      }
    ])

    editor.undoAction()
    expect(node().styleRuns).toEqual([])
  })

  test('keeps a bound color variable on selected words after deselecting and updates when the variable changes', async () => {
    const { editor, id, node } = await editingWorld()
    editor.updateNodeWithUndo(id, editor.layerChanges(id, { text: 'Keep two words black' }), 'Text')
    editor.startTextEditing(id)
    const state = expectDefined(editor.textEditor?.state, 'text editor state')
    state.selectionAnchor = 5
    state.cursor = 14 // "two words"

    const layerFills = node().fills
    const colors = editor.graph.createCollection('Colors')
    const accent = editor.graph.createVariable('Accent', 'COLOR', colors.id, {
      r: 0,
      g: 0,
      b: 1,
      a: 1
    })

    editor.bindVariable(id, 'fills/0/color', accent.id)
    editor.commitTextEdit()

    editor.updateVariableValue(accent.id, colors.defaultModeId, {
      r: 0,
      g: 1,
      b: 0,
      a: 0.75
    })

    expect(node().fills).toEqual(layerFills)
    expect(node().styleRuns).toEqual([
      {
        start: 5,
        length: 9,
        style: {
          fills: [
            {
              ...layerFills[0],
              color: { r: 0, g: 1, b: 0, a: 1 },
              opacity: 0.75
            }
          ],
          boundVariables: { 'fills/0/color': accent.id }
        }
      }
    ])

    // Unbinding the range removes the variable reference while keeping its fill color.
    editor.startTextEditing(id)
    const edited = expectDefined(editor.textEditor?.state, 'text editor state')
    edited.selectionAnchor = 5
    edited.cursor = 14
    editor.unbindVariable(id, 'fills/0/color')
    editor.commitTextEdit()

    editor.updateVariableValue(accent.id, colors.defaultModeId, {
      r: 1,
      g: 0,
      b: 0,
      a: 1
    })

    expect(node().styleRuns).toEqual([
      {
        start: 5,
        length: 9,
        style: {
          fills: [
            {
              ...layerFills[0],
              color: { r: 0, g: 1, b: 0, a: 1 },
              opacity: 0.75
            }
          ]
        }
      }
    ])
  })

  test('binds a color variable to the layer when no characters are selected', async () => {
    const { editor, id, node } = await editingWorld()
    const state = expectDefined(editor.textEditor?.state, 'text editor state')
    state.selectionAnchor = null
    const colors = editor.graph.createCollection('Colors')
    const brand = editor.graph.createVariable('brand', 'COLOR', colors.id, {
      r: 0.2,
      g: 0.6,
      b: 0.9,
      a: 1
    })

    editor.bindVariable(id, 'fills/0/color', brand.id)

    expect(node().boundVariables['fills/0/color']).toBe(brand.id)
    expect(node().fills[0].color).toEqual({ r: 0.2, g: 0.6, b: 0.9, a: 1 })
    expect(node().styleRuns).toEqual([])
  })

  test('does not copy layer text bindings into a range and preserves other copied fill bindings', async () => {
    const { editor, id, node } = await editingWorld()
    const colors = editor.graph.createCollection('Colors')
    const primary = editor.graph.createVariable('primary', 'COLOR', colors.id, {
      r: 0.1,
      g: 0.1,
      b: 0.1,
      a: 1
    })
    const secondary = editor.graph.createVariable('secondary', 'COLOR', colors.id, {
      r: 0.2,
      g: 0.2,
      b: 0.8,
      a: 1
    })
    const accent = editor.graph.createVariable('accent', 'COLOR', colors.id, {
      r: 0.9,
      g: 0.2,
      b: 0.3,
      a: 1
    })
    const typo = editor.graph.createCollection('Typography')
    const bodySize = editor.graph.createVariable('bodySize', 'FLOAT', typo.id, 16)

    const secondFill: Fill = { ...RED, color: { r: 0.2, g: 0.2, b: 0.8, a: 1 } }
    editor.graph.updateNode(id, { fills: [node().fills[0], secondFill] })
    editor.graph.bindVariable(id, 'fontSize', bodySize.id)
    editor.graph.bindVariable(id, 'fills/0/color', primary.id)
    editor.graph.bindVariable(id, 'fills/1/color', secondary.id)

    editor.bindVariable(id, 'fills/0/color', accent.id)

    const [run] = node().styleRuns
    expect(run?.style.boundVariables).toEqual({
      'fills/0/color': accent.id,
      'fills/1/color': secondary.id
    })

    editor.commitTextEdit()
    editor.updateVariableValue(secondary.id, colors.defaultModeId, {
      r: 0.4,
      g: 0.8,
      b: 0.5,
      a: 1
    })
    expect(node().fills[1].color).toEqual({ r: 0.4, g: 0.8, b: 0.5, a: 1 })
    expect(node().styleRuns[0]?.style.fills?.[1]?.color).toEqual({
      r: 0.4,
      g: 0.8,
      b: 0.5,
      a: 1
    })
  })

  test('reports bound and mixed selection fill bindings and unbinds inherited layer fill bindings', async () => {
    const { editor, id } = await editingWorld()
    const colors = editor.graph.createCollection('Colors')
    const primary = editor.graph.createVariable('primary', 'COLOR', colors.id, {
      r: 0.1,
      g: 0.1,
      b: 0.1,
      a: 1
    })
    const accent = editor.graph.createVariable('accent', 'COLOR', colors.id, {
      r: 0.9,
      g: 0.2,
      b: 0.3,
      a: 1
    })

    editor.graph.bindVariable(id, 'fills/0/color', primary.id)
    editor.bindVariable(id, 'fills/0/color', accent.id)

    expect(editor.getSelectionVariableBinding(id, 'fills/0/color')).toEqual({
      mixed: false,
      variableId: accent.id
    })

    const state = expectDefined(editor.textEditor?.state, 'text editor state')
    state.selectionAnchor = 0
    state.cursor = 5 // "Hello"
    expect(editor.getSelectionVariableBinding(id, 'fills/0/color')).toEqual({
      mixed: false,
      variableId: primary.id
    })

    state.selectionAnchor = 4
    state.cursor = 8 // "o wo" spans primary and accent
    expect(editor.getSelectionVariableBinding(id, 'fills/0/color')).toEqual({ mixed: true })

    // Unbinding "Hello" leaves the layer variable intact while detaching the selected range.
    state.selectionAnchor = 0
    state.cursor = 5
    editor.unbindVariable(id, 'fills/0/color')
    expect(editor.getSelectionVariableBinding(id, 'fills/0/color')).toEqual({
      mixed: false,
      variableId: undefined
    })
    expect(editor.graph.getNode(id)?.boundVariables['fills/0/color']).toBe(primary.id)
  })

  test('materializes fills when binding to the same layer variable and unbinding the range', async () => {
    const { editor, id, node } = await editingWorld()
    const colors = editor.graph.createCollection('Colors')
    const initialColor = { r: 0.2, g: 0.4, b: 0.8, a: 1 }
    const primary = editor.graph.createVariable('primary', 'COLOR', colors.id, initialColor)

    editor.graph.bindVariable(id, 'fills/0/color', primary.id)
    // Bind "world" to the same variable as the layer, then unbind only "world".
    editor.bindVariable(id, 'fills/0/color', primary.id)
    editor.unbindVariable(id, 'fills/0/color')
    editor.commitTextEdit()

    editor.updateVariableValue(primary.id, colors.defaultModeId, { r: 0.9, g: 0.1, b: 0.2, a: 1 })

    expect(node().fills[0].color).toEqual({ r: 0.9, g: 0.1, b: 0.2, a: 1 })
    expect(node().styleRuns).toHaveLength(1)
    expect(node().styleRuns[0]?.style.fills?.[0]?.color).toEqual(initialColor)
    expect(node().styleRuns[0]?.style.boundVariables).toBeUndefined()
  })

  test('record a dragged size as one step back to the runs it started from', async () => {
    const { editor, id, node } = await editingWorld()

    editor.updateNode(id, { fontSize: 30 })
    editor.updateNode(id, { fontSize: 40 })
    editor.commitNodeUpdate(id, { fontSize: 14 }, 'Change fontSize')

    expect(node().fontSize).toBe(14)
    expect(node().styleRuns).toEqual([{ start: 6, length: 5, style: { fontSize: 40 } }])
    editor.undoAction()
    expect(node().styleRuns).toEqual([])
    editor.redoAction()
    expect(node().styleRuns).toEqual([{ start: 6, length: 5, style: { fontSize: 40 } }])
  })

  test('style the layer when no characters are selected', async () => {
    const { editor, id, node } = await editingWorld()
    const state = expectDefined(editor.textEditor?.state, 'text editor state')
    state.selectionAnchor = null

    editor.updateNodeWithUndo(id, { fills: [RED] }, 'Change fill')

    expect(node().fills).toEqual([RED])
    expect(node().styleRuns).toEqual([])
    expect(editor.getTextSelectionStyle(node())).toBeNull()
  })
})

describe('text case while text is edited', () => {
  test('case the selected characters and show their case', async () => {
    const { editor, id, node } = await editingWorld()

    editor.updateNodeWithUndo(id, { textCase: 'UPPER' }, 'Change text case')

    expect(node().textCase).toBe('ORIGINAL')
    expect(node().styleRuns).toEqual([{ start: 6, length: 5, style: { textCase: 'UPPER' } }])
    expect(editor.getTextSelectionStyle(node())?.textCase).toBe('UPPER')
    editor.undoAction()
    expect(node().styleRuns).toEqual([])
  })

  test('show only the layer properties of the selected characters', async () => {
    const { editor, node } = await editingWorld()
    const style = expectDefined(editor.getTextSelectionStyle(node()), 'selection style')
    expect(Object.keys(style)).not.toContain('boundVariables')
    expect(Object.keys(style)).not.toContain('hyperlink')
  })
})

describe('panel edits to a text layer whose characters a range styled', () => {
  const BLUE: Fill = { ...RED, color: { r: 0, g: 0, b: 1, a: 1 } }

  /** "Hello" drawn at 40 and red by a range over all of it, over the layer's own 14. */
  function rangeStyled() {
    const editor = createEditor()
    cleanups.push(() => editor.dispose())
    const text = editor.graph.createNode('TEXT', editor.state.currentPageId, {
      text: 'Hello',
      fontSize: 14,
      styleRuns: [{ start: 0, length: 5, style: { fontSize: 40, fills: [RED] } }]
    })
    const node = () => expectDefined(editor.graph.getNode(text.id), 'text')
    return { editor, id: text.id, node }
  }

  test('show the style its characters are drawn in', () => {
    const { editor, node } = rangeStyled()
    expect(editor.getTextSelectionStyle(node())).toMatchObject({ fontSize: 40, fills: [RED] })
  })

  test('style every character, as Figma does, and undo to the range', () => {
    const { editor, id, node } = rangeStyled()
    const runs = node().styleRuns

    editor.updateNodeWithUndo(id, editor.layerChanges(id, { fontSize: 24 }), 'Change fontSize')
    expect(node().fontSize).toBe(24)
    expect(node().styleRuns).toEqual([{ start: 0, length: 5, style: { fills: [RED] } }])

    editor.updateNodeWithUndo(id, editor.layerChanges(id, { fills: [BLUE] }), 'Change fills')
    expect(node().fills).toEqual([BLUE])
    expect(node().styleRuns).toEqual([])

    editor.undoAction()
    editor.undoAction()
    expect(node().fontSize).toBe(14)
    expect(node().styleRuns).toEqual(runs)
  })

  test('leave no empty range on a copy once every character takes the style', () => {
    const { editor, id } = rangeStyled()
    editor.select([id])
    editor.duplicateSelected()
    const [copy] = editor.state.selectedIds
    editor.updateNodeWithUndo(
      copy,
      editor.layerChanges(copy, { fontSize: 24, fills: [BLUE] }),
      'Change style'
    )
    expect(editor.graph.getNode(copy)?.styleRuns).toEqual([])
  })

  test('leave a change that styles nothing as it is', () => {
    const { editor, id } = rangeStyled()
    expect(editor.layerChanges(id, { textAlignHorizontal: 'CENTER' })).toEqual({
      textAlignHorizontal: 'CENTER'
    })
  })
})

describe('links', () => {
  const LINK = { type: 'URL' as const, value: 'https://openpencil.dev' }

  test('link the selected characters, and undo the link', async () => {
    const { editor, id, node } = await editingWorld()

    editor.setTextLink(id, LINK)

    expect(node().styleRuns).toEqual([{ start: 6, length: 5, style: { hyperlink: LINK } }])
    expect(editor.getTextLink(id)).toEqual(LINK)
    editor.undoAction()
    expect(node().styleRuns).toEqual([])
    expect(editor.getTextLink(id)).toBeNull()
  })

  test('link the whole text when it is not being edited, and remove the link', async () => {
    const { editor, id, node } = await editingWorld()
    editor.commitTextEdit()

    editor.setTextLink(id, LINK)
    expect(node().styleRuns).toEqual([{ start: 0, length: 11, style: { hyperlink: LINK } }])
    editor.setTextLink(id, null)
    expect(editor.getTextLink(id)).toBeNull()
  })
})
