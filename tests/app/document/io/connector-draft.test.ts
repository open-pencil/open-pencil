import { expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'

import { createDocumentChanges } from '@/app/document/io/changes'

/** Lets the tracker tell a change outside the history from one a step follows in its task. */
const settle = () =>
  new Promise<void>((resolve) => {
    queueMicrotask(resolve)
  })

async function withSavedRectangle(
  run: (
    editor: ReturnType<typeof createEditor>,
    id: string,
    changes: ReturnType<typeof createDocumentChanges>
  ) => Promise<void>
) {
  const editor = createEditor()
  const id = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, { width: 20 }).id
  const changes = createDocumentChanges(editor)
  try {
    await settle()
    changes.markSaved()
    await run(editor, id, changes)
  } finally {
    changes.dispose()
    editor.dispose()
  }
}

test('cancelling or undoing a connector drawn over several pointer events restores saved state', async () => {
  await withSavedRectangle(async (editor, id, changes) => {
    editor.select([id])
    const drag = async (finish: () => void) => {
      editor.connectorBegin(20, 10)
      editor.connectorDrag(100, 10)
      await settle()
      finish()
      await settle()
    }
    await drag(() => editor.connectorCancel())
    expect([editor.undo.isRecording, changes.hasUnsavedChanges()]).toEqual([false, false])
    await drag(() => editor.connectorRelease(200, 10, true))
    expect([editor.undo.isRecording, changes.hasUnsavedChanges()]).toEqual([false, true])
    editor.undoAction()
    expect(changes.hasUnsavedChanges()).toBe(false)
    editor.redoAction()
    expect(changes.hasUnsavedChanges()).toBe(true)
  })
})

test('a connector given up after a save caught it leaves the document unsaved', async () => {
  await withSavedRectangle(async (editor, id, changes) => {
    editor.select([id])
    editor.connectorBegin(20, 10)
    editor.connectorDrag(100, 10)
    await settle()
    changes.markSaved()
    // A second save of the same unfinished connector, as an autosave after a manual one.
    changes.markSaved()
    editor.connectorCancel()
    await settle()
    expect(changes.hasUnsavedChanges()).toBe(true)
    changes.markSaved()
    expect(changes.hasUnsavedChanges()).toBe(false)
  })
})
