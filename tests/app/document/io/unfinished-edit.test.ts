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

for (const [during, act] of [
  ['an undo', (editor: ReturnType<typeof createEditor>) => editor.undoAction()],
  [
    "an agent's step",
    (editor: ReturnType<typeof createEditor>) =>
      editor.undo.pushStep({ label: 'Agent edit', changes: [] })
  ]
] as const) {
  test(`a save after ${during} during a connector still holds the unfinished connector`, async () => {
    await withSavedRectangle(async (editor, id, changes) => {
      editor.updateNodeWithUndo(id, { width: 40 }, 'Resize')
      editor.select([id])
      editor.connectorBegin(20, 10)
      editor.connectorDrag(100, 10)
      await settle()
      act(editor)
      await settle()
      changes.markSaved()
      editor.connectorCancel()
      await settle()
      expect(changes.hasUnsavedChanges()).toBe(true)
    })
  })
}

test('undo and redo back to the saved step leave a connector being drawn unsaved', async () => {
  await withSavedRectangle(async (editor, id, changes) => {
    editor.updateNodeWithUndo(id, { width: 40 }, 'Resize')
    changes.markSaved()
    editor.select([id])
    editor.connectorBegin(20, 10)
    editor.connectorDrag(100, 10)
    await settle()
    editor.undoAction()
    editor.redoAction()
    await settle()
    expect(changes.hasUnsavedChanges()).toBe(true)
    editor.connectorCancel()
    await settle()
    expect(changes.hasUnsavedChanges()).toBe(false)
  })
})

test('a save holds an edit finished while another, which changes nothing, is open', async () => {
  await withSavedRectangle(async (editor, id, changes) => {
    const closeEdit = editor.undo.openEdit()
    editor.updateNodeWithUndo(id, { width: 40 }, 'Resize')
    await settle()
    changes.markSaved()
    closeEdit()
    editor.undo.discardEdit()
    expect(changes.hasUnsavedChanges()).toBe(false)
  })
})

test("a save during an agent's call holds its changes through an undo, until it settles", async () => {
  await withSavedRectangle(async (editor, id, changes) => {
    editor.updateNodeWithUndo(id, { width: 40 }, 'Resize')
    const download = Promise.withResolvers<undefined>()
    const agent = editor.recordEditAsync({ label: 'Agent: eval' }, async () => {
      editor.graph.updateNode(id, { x: 40 })
      await editor.graph.waitOutsideEdit(download.promise)
      throw new Error('failed part way')
    })
    editor.undoAction()
    await settle()
    changes.markSaved()

    download.resolve(undefined)
    await expect(agent).rejects.toThrow('failed part way')
    await settle()
    expect(editor.graph.getNode(id)?.x).toBe(0)
    expect(changes.hasUnsavedChanges()).toBe(true)
  })
})
