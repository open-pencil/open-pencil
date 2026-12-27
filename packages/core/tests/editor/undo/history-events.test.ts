import { expect, test } from 'bun:test'

import { createEditor, type EditorUndoEntry } from '@open-pencil/core'

/**
 * A step whose change touches only the view of a page that is not on screen, so replaying it
 * changes nothing: these tests follow what history publishes, not what it changes.
 */
const entry: EditorUndoEntry = {
  label: 'Edit',
  changes: [{ kind: 'slide-view', side: 'after', pageId: 'not-on-screen' }]
}

test('publishes history changes independently of scene mutations', () => {
  const editor = createEditor()
  const observed: Array<[boolean, boolean]> = []
  const off = editor.onEditorEvent('history:changed', () => {
    observed.push([editor.undo.canUndo, editor.undo.canRedo])
  })
  const sceneVersion = editor.state.sceneVersion
  try {
    editor.undo.push(entry)
    editor.undo.undo()
    editor.undo.redo()
    editor.undo.clear()
    expect(observed).toEqual([
      [true, false],
      [false, true],
      [true, false],
      [false, false]
    ])
    expect(editor.state.sceneVersion).toBe(sceneVersion)
  } finally {
    off()
    editor.dispose()
  }
})

test('publishes committed batches and coalescing but not pending or rolled-back batches', () => {
  const editor = createEditor()
  const labels: Array<string | null> = []
  const off = editor.onEditorEvent('history:changed', () => labels.push(editor.undo.undoLabel))
  try {
    editor.undo.beginBatch('Cancelled')
    editor.undo.push(entry)
    editor.undo.rollbackBatch()
    expect(labels).toEqual([])
    editor.undo.beginBatch('Batch', 'same-edit')
    editor.undo.push(entry)
    editor.undo.beginBatch('Nested')
    editor.undo.push(entry)
    editor.undo.commitBatch()
    expect(labels).toEqual([])
    editor.undo.commitBatch()
    editor.undo.push({ ...entry, label: 'Coalesced', coalesceKey: 'same-edit' })
    expect(labels).toEqual(['Batch', 'Coalesced'])
  } finally {
    off()
    editor.dispose()
  }
})

test('an edit or batch that ends without a step is published as discarded, not as history', () => {
  const editor = createEditor()
  const events: string[] = []
  const offs = [
    editor.onEditorEvent('history:changed', () => events.push('history')),
    editor.onEditorEvent('edit:discarded', () => events.push('discarded'))
  ]
  const card = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, { width: 10 })
  try {
    editor.undo.beginBatch('Drag')
    editor.undo.push(entry)
    editor.undo.rollbackBatch()
    expect(() =>
      editor.recordEdit({ label: 'Script' }, () => {
        editor.graph.updateNode(card.id, { x: 40 })
        throw new Error('failed')
      })
    ).toThrow('failed')
    editor.recordEdit({ label: 'Read' }, () => undefined)
    editor.recordEdit({ label: 'Move' }, () => editor.graph.updateNode(card.id, { x: 40 }))
    expect(events).toEqual(['discarded', 'discarded', 'discarded', 'history'])
  } finally {
    for (const off of offs) off()
    editor.dispose()
  }
})
