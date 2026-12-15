import { expect, test } from 'bun:test'

import type { HistoryChange } from '@open-pencil/scene-graph/undo'
import { createValueHistory, setValue } from '@open-pencil/test-support/undo'

test('history says why it changed', () => {
  const changes: HistoryChange[] = []
  const recorded: (string | undefined)[] = []
  const { undo, state } = createValueHistory({
    onChange: (change, step) => {
      changes.push(change)
      if (change === 'record' || change === 'join') recorded.push(step?.label)
    }
  })
  undo.push(setValue(state, 'x', 1, 'Move'))
  undo.extendLastStep(setValue(state, 'y', 1, 'Snap'))
  undo.runBatch('Nudge', () => undo.push(setValue(state, 'x', 2)))
  // A batch that changed nothing is no step, so history does not change.
  undo.runBatch('Empty', () => undefined)
  undo.undo()
  undo.redo()
  undo.clear()
  expect(changes).toEqual(['record', 'join', 'record', 'undo', 'redo', 'clear'])
  expect(recorded).toEqual(['Move', 'Move', 'Nudge'])
})
