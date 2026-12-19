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

test('a stretch of recording lasts until nothing is open, through steps made meanwhile', () => {
  const { undo } = createValueHistory()
  expect(undo.recordingRun).toBeNull()

  const end = undo.openEdit()
  const run = undo.recordingRun
  expect(run).not.toBeNull()
  undo.pushStep({ label: 'Other', changes: [] })
  undo.undo()
  undo.runBatch('Nested', () => undo.push({ label: 'Nested', changes: [] }))
  expect(undo.recordingRun).toBe(run)
  end()
  expect(undo.recordingRun).toBeNull()

  undo.beginBatch('Drag')
  expect(undo.recordingRun).not.toBe(run)
  undo.commitBatch()
})
