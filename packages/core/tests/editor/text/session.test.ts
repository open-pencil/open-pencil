import { describe, expect, test } from 'bun:test'

import { editingWorldFixture } from '#core-tests/editor/text/helpers'

import type { CharacterStyleOverride, StyleRun } from '@open-pencil/scene-graph'
import { copyStyleRuns } from '@open-pencil/scene-graph/copy'

const editingText = editingWorldFixture()
const BOLD_WORLD: StyleRun = { start: 6, length: 5, style: { fontWeight: 700 } }

describe('text edit sessions', () => {
  test.each<[string, CharacterStyleOverride]>([
    ['a link', { hyperlink: { type: 'URL', value: 'https://example.com' } }],
    ['a letter case', { textCase: 'UPPER' }],
    ['a face', { fontStyle: 'Display' }],
    ['a font variation', { fontVariations: [{ axis: 'wght', value: 550 }] }],
    ['a fill style', { fillStyleId: 'S:fill' }],
    ['a variable', { boundVariables: { fontSize: 'VariableID:1:2' } }]
  ])('an edit that only gives a range %s is one undo step', async (_, style) => {
    const { editor, id, node } = await editingText({ styleRuns: [BOLD_WORLD] })
    editor.updateTextEditNode(id, {
      styleRuns: [{ ...BOLD_WORLD, style: { ...BOLD_WORLD.style, ...style } }]
    })
    editor.commitTextEdit()

    expect(node().styleRuns[0]?.style).toMatchObject(style)
    editor.undoAction()
    expect(node().styleRuns).toEqual([BOLD_WORLD])
  })

  test('an edit that changes nothing records no step', async () => {
    const { editor, id, node } = await editingText({ styleRuns: [BOLD_WORLD] })
    editor.updateTextEditNode(id, { styleRuns: copyStyleRuns(node().styleRuns) })
    editor.commitTextEdit()
    expect(editor.undo.canUndo).toBe(false)
  })
})
