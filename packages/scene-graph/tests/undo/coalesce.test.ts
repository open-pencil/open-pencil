import { expect, test } from 'bun:test'

import { createValueHistory, setValue, type ValueChange } from '@open-pencil/test-support/undo'

test('steps sharing a coalesce key undo and redo together, each change of the run included', () => {
  const { undo, state } = createValueHistory()
  // Each step changes what the other does not, as a source editor's edits of different blocks do.
  undo.push(setValue(state, 'a', 1, 'Edit', 'typing'))
  undo.push(setValue(state, 'b', 2, 'Edit', 'typing'))
  expect(undo.peekUndo(1)).toBeUndefined()

  undo.undo()
  expect(state).toEqual({ a: 0, b: 0 })
  undo.redo()
  expect(state).toEqual({ a: 1, b: 2 })
})

test('steps of one field sharing a key undo to the value before the run', () => {
  const { undo, state } = createValueHistory({}, { opacity: 1 })
  undo.push(setValue(state, 'opacity', 0.8, 'Opacity', 'drag'))
  undo.push(setValue(state, 'opacity', 0.5, 'Opacity', 'drag'))
  undo.undo()
  expect(state.opacity).toBe(1)
  undo.redo()
  expect(state.opacity).toBe(0.5)
})

test('a run joined by a coalesce key keeps one change where merge makes one of two', () => {
  // Two changes of one key are one change from the first's value to the last's.
  const merge = (previous: ValueChange, next: ValueChange): ValueChange | null =>
    previous.key === next.key ? { key: next.key, from: previous.from, to: next.to } : null
  const { undo, state, applied } = createValueHistory({ merge }, { opacity: 1 })
  undo.push(setValue(state, 'opacity', 0.8, 'Opacity', 'drag'))
  undo.push(setValue(state, 'opacity', 0.5, 'Opacity', 'drag'))
  undo.push(setValue(state, 'width', 10, 'Opacity', 'drag'))

  expect(undo.peekUndo()?.changes).toEqual([
    { key: 'opacity', from: 1, to: 0.5 },
    { key: 'width', from: 0, to: 10 }
  ])
  undo.undo()
  expect(state).toEqual({ opacity: 1, width: 0 })
  expect(applied).toEqual(['undo width', 'undo opacity'])
})

test('steps with different keys stay apart', () => {
  const { undo, state } = createValueHistory()
  undo.push(setValue(state, 'a', 1, 'First', 'one'))
  undo.push(setValue(state, 'a', 2, 'Second', 'two'))
  expect(undo.undo()).toBe('Second')
  expect(state.a).toBe(1)
})
