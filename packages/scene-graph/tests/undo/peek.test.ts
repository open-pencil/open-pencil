import { expect, test } from 'bun:test'

import type { UndoEntry } from '@open-pencil/scene-graph/undo'
import {
  createValueHistory,
  emptyEntry,
  setValue,
  type ValueChange
} from '@open-pencil/test-support/undo'

/** A recorded step as the entry it was pushed as, which it is. */
const asEntry = (step: UndoEntry<ValueChange> | undefined) => step

test('peeks entries from the top of the undo stack without changing it', () => {
  const { undo } = createValueHistory()
  const first = emptyEntry('First')
  const second = emptyEntry('Second')
  undo.push(first)
  undo.push(second)

  expect(asEntry(undo.peekUndo())).toBe(second)
  expect(asEntry(undo.peekUndo(1))).toBe(first)
  expect(undo.peekUndo(2)).toBeUndefined()
  expect(undo.undoLabel).toBe('Second')

  undo.undo()
  expect(asEntry(undo.peekUndo())).toBe(first)
})

test('peeks entries from the top of the redo stack, the next Redo first', () => {
  const { undo } = createValueHistory()
  const first = emptyEntry('First')
  const second = emptyEntry('Second')
  undo.push(first)
  undo.push(second)
  undo.undo()
  undo.undo()

  expect(asEntry(undo.peekRedo())).toBe(first)
  expect(asEntry(undo.peekRedo(1))).toBe(second)
  expect(undo.peekRedo(2)).toBeUndefined()
  undo.redo()
  expect(asEntry(undo.peekRedo())).toBe(second)
})

test('stateOf says whether an entry is applied, undone, or gone from the history', () => {
  const { undo } = createValueHistory()
  const first = emptyEntry('First')
  const second = emptyEntry('Second')
  undo.push(first)
  undo.push(second)
  undo.undo()
  expect(undo.stateOf(String(first.id))).toBe('applied')
  expect(undo.stateOf(String(second.id))).toBe('undone')

  // A new edit clears Redo, so the undone entry leaves the history.
  undo.push(emptyEntry('Third'))
  expect(undo.stateOf(String(second.id))).toBeNull()
})

test('stacks list both stacks oldest first', () => {
  const { undo, state } = createValueHistory()
  const first = setValue(state, 'a', 1, 'First')
  const second = setValue(state, 'a', 2, 'Second')
  const third = setValue(state, 'a', 3, 'Third')
  undo.push(first)
  undo.push(second)
  undo.push(third)
  undo.undo()
  undo.undo()
  expect(undo.stacks.undo.map(asEntry)).toEqual([first])
  // Redo applies the newest undone step last, so the stack's top is the next one.
  expect(undo.stacks.redo.map(asEntry)).toEqual([third, second])
})

test('every step is plain data that survives structuredClone and replays from the copy', () => {
  const { undo, state } = createValueHistory()
  undo.runBatch('Drag', () => {
    undo.push(setValue(state, 'x', 1))
    undo.push(setValue(state, 'y', 2))
  })
  undo.push(setValue(state, 'x', 5, 'Nudge', 'nudge'))
  undo.extendLastStep(setValue(state, 'z', 1, 'Snap'))
  undo.undo()

  const copy = structuredClone(undo.stacks)
  expect(copy).toEqual(undo.stacks)

  // A fresh history over a copy of the state, holding the cloned steps, replays the same way.
  const replica = createValueHistory({}, { ...state })
  for (const step of copy.undo) replica.undo.push(step)
  replica.undo.undo()
  expect(replica.state).toEqual({ x: 0, y: 0, z: 0 })
})
