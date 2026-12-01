import { afterEach, describe, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { readSpecBlock } from '@open-pencil/scene-graph/specs'

/** Editors a test made, disposed after it so none stays subscribed to the shared font events. */
const editors: ReturnType<typeof createEditor>[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
})

/** A spec in a new editor, its blocks drawn from `markdown`. */
async function setup(markdown: string) {
  const editor = createEditor()
  editors.push(editor)
  const pageId = editor.graph.getPages()[0].id
  const spec = await editor.placeSpecMarkdown(pageId, { x: 0, y: 0 }, markdown)
  return { editor, spec }
}

/** What each block of the spec recorded, once Comark has written what was typed. */
async function recorded(editor: ReturnType<typeof createEditor>, specId: string) {
  // Comark writes on the next task; two turns let the write after it land.
  for (let turn = 0; turn < 3; turn++) {
    await new Promise((resolve) => {
      setTimeout(resolve, 0)
    })
  }
  return editor.graph.getChildren(specId).map((layer) => readSpecBlock(layer)?.source)
}

describe('a spec block records the Markdown Comark writes from its text', () => {
  test('after its text changes, and back after an undo', async () => {
    const { editor, spec } = await setup('# Title\n\nOld words.\n')
    const paragraph = editor.graph.getChildren(spec.id)[1]
    editor.updateNodeWithUndo(paragraph.id, { text: 'New words.', styleRuns: [] }, 'Type')
    expect(await recorded(editor, spec.id)).toEqual(['# Title', 'New words.'])

    editor.undo.undo()
    expect(await recorded(editor, spec.id)).toEqual(['# Title', 'Old words.'])
    editor.undo.redo()
    expect(await recorded(editor, spec.id)).toEqual(['# Title', 'New words.'])
  })

  test('when another edit lands before Comark has written the first', async () => {
    const { editor, spec } = await setup('First.\n\nSecond.\n')
    const [first, second] = editor.graph.getChildren(spec.id)
    editor.updateNodeWithUndo(first.id, { text: 'First, typed.', styleRuns: [] }, 'Type')
    editor.updateNodeWithUndo(second.id, { text: 'Second, typed.', styleRuns: [] }, 'Type')
    editor.updateNodeWithUndo(first.id, { text: 'First, typed again.', styleRuns: [] }, 'Type')
    expect(await recorded(editor, spec.id)).toEqual(['First, typed again.', 'Second, typed.'])
  })

  test('recording takes no undo step of its own', async () => {
    const { editor, spec } = await setup('Old words.\n')
    const [paragraph] = editor.graph.getChildren(spec.id)
    editor.updateNodeWithUndo(paragraph.id, { text: 'New words.', styleRuns: [] }, 'Type')
    await recorded(editor, spec.id)
    expect(editor.undo.peekUndo()?.label).toBe('Type')
  })
})
