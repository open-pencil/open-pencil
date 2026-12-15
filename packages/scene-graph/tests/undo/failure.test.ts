import { expect, test } from 'bun:test'

import { UndoManager } from '@open-pencil/scene-graph/undo'

type Write = { key: string; from: number; to: number }

/** A history over `state` whose replay of the key `broken` fails, as a step that cannot apply. */
function failingHistory(state: Record<string, number>) {
  return new UndoManager<Write>({
    apply: (change, side) => {
      if (change.key === 'broken') throw new Error('cannot apply')
      state[change.key] = side === 'after' ? change.to : change.from
    }
  })
}

test('an undo that fails part way leaves the document and the history as they were', () => {
  const state = { a: 1, b: 1 }
  const undo = failingHistory(state)
  undo.push({
    label: 'Edit',
    changes: [
      { key: 'broken', from: 0, to: 1 },
      { key: 'a', from: 0, to: 1 },
      { key: 'b', from: 0, to: 1 }
    ]
  })
  // Undo takes back b and a before it reaches the change that fails.
  expect(() => undo.undo()).toThrow('cannot apply')
  expect(state).toEqual({ a: 1, b: 1 })
  expect(undo.undoLabel).toBe('Edit')
  expect(undo.canRedo).toBe(false)
})

test('a redo that fails part way leaves the document and the history as they were', () => {
  const state = { a: 0 }
  const undo = failingHistory(state)
  undo.push({
    label: 'Edit',
    changes: [
      { key: 'a', from: 0, to: 1 },
      { key: 'broken', from: 0, to: 1 }
    ]
  })
  state.a = 0
  undo.load({ undo: [], redo: undo.stacks.undo })
  expect(() => undo.redo()).toThrow('cannot apply')
  expect(state).toEqual({ a: 0 })
  expect(undo.redoLabel).toBe('Edit')
})

test('a change that cannot be put back is reported with the error that stopped the step', () => {
  const state: Record<string, number> = { a: 0, b: 0 }
  const undo = new UndoManager<Write>({
    apply: (change, side) => {
      if (change.key === 'broken') throw new Error('cannot apply')
      if (change.key === 'b' && side === 'before') throw new Error('cannot put back')
      state[change.key] = side === 'after' ? change.to : change.from
    }
  })
  undo.load({
    undo: [],
    redo: [
      {
        label: 'Edit',
        changes: [
          { key: 'a', from: 0, to: 1 },
          { key: 'b', from: 0, to: 1 },
          { key: 'broken', from: 0, to: 1 }
        ]
      }
    ]
  })
  let thrown: unknown
  try {
    undo.redo()
  } catch (error) {
    thrown = error
  }
  expect(thrown).toBeInstanceOf(AggregateError)
  const messages = thrown instanceof AggregateError ? thrown.errors.map(String) : []
  expect(messages).toEqual(['Error: cannot apply', 'Error: cannot put back'])
  // Rollback takes b back first, which fails, and goes on to put a back.
  expect(state).toEqual({ a: 0, b: 1 })
  expect(undo.redoLabel).toBe('Edit')
})
