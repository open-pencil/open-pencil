import { expect, test } from 'bun:test'

import { createValueHistory } from '@open-pencil/test-support/undo'

test('an open edit records until it is ended, once', () => {
  const { undo } = createValueHistory()
  expect(undo.isRecording).toBe(false)

  const end = undo.openEdit()
  const other = undo.openEdit()
  expect(undo.isRecording).toBe(true)

  end()
  end()
  expect(undo.isRecording).toBe(true)
  other()
  expect(undo.isRecording).toBe(false)
})

test('a batch records as an open edit does', () => {
  const { undo } = createValueHistory()
  undo.beginBatch('Drag')
  expect(undo.isRecording).toBe(true)
  undo.commitBatch()
  expect(undo.isRecording).toBe(false)
})

test('a draft lasts until it is ended, once, through steps made meanwhile', () => {
  const { undo } = createValueHistory()
  const end = undo.openDraft()
  expect([undo.isDrafting, undo.isRecording]).toEqual([true, true])
  undo.pushStep({ label: 'Other', changes: [] })
  undo.undo()
  expect(undo.isDrafting).toBe(true)
  end()
  end()
  expect([undo.isDrafting, undo.isRecording]).toEqual([false, false])

  undo.openEdit()
  expect(undo.isDrafting).toBe(false)
})
