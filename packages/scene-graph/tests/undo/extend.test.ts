import { expect, test } from 'bun:test'

import { createValueHistory, emptyEntry, setValue } from '@open-pencil/test-support/undo'

test('a change a step caused joins it, so undo and redo apply them together', () => {
  const { undo, state, applied } = createValueHistory()
  const step = setValue(state, 'move', 1, 'Move')
  undo.push(step)
  const joined = undo.extendLastStep(setValue(state, 'carry', 1, 'Carry'))
  expect(joined).toBe(true)
  undo.undo()
  undo.redo()
  expect(applied).toEqual(['undo carry', 'undo move', 'redo move', 'redo carry'])
  // The step is still the one its caller recorded, holding the joined change as data.
  expect(undo.stateOf(String(step.id))).toBe('applied')
  expect(step.changes.map(({ key }) => key)).toEqual(['move', 'carry'])
})

test('a joined change merges into the step where merge makes one of them', () => {
  const { undo, state } = createValueHistory({
    merge: (previous, next) =>
      previous.key === next.key ? { key: next.key, from: previous.from, to: next.to } : null
  })
  const step = setValue(state, 'x', 10, 'Move')
  undo.push(step)
  undo.extendLastStep(setValue(state, 'x', 12, 'Snap'))
  expect(step.changes).toEqual([{ key: 'x', from: 0, to: 12 }])
  undo.undo()
  expect(state.x).toBe(0)
})

test('there is nothing to join before the first step', () => {
  const { undo } = createValueHistory()
  expect(undo.extendLastStep(emptyEntry('Carry'))).toBe(false)
})

test('undo and redo say they are replaying while a step runs', () => {
  const seen: boolean[] = []
  const { undo, state } = createValueHistory({
    runReplay: (replay) => {
      replay()
      seen.push(undo.isReplaying)
    }
  })
  undo.push(setValue(state, 'x', 1, 'Edit'))
  expect(undo.isReplaying).toBe(false)
  undo.undo()
  undo.redo()
  expect(seen).toEqual([true, true])
  expect(undo.isReplaying).toBe(false)
})
