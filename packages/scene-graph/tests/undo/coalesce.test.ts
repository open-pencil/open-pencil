import { expect, test } from 'bun:test'

import { UndoManager } from '@open-pencil/scene-graph/undo'

test('steps sharing a coalesce key undo and redo together, each change of the run included', () => {
  const undo = new UndoManager()
  const state = { a: 0, b: 0 }
  const set = (key: 'a' | 'b', from: number, to: number) => ({
    label: 'Edit',
    coalesceKey: 'typing',
    forward: () => {
      state[key] = to
    },
    inverse: () => {
      state[key] = from
    }
  })
  // Each step changes what the other does not, as a source editor's edits of different blocks do.
  state.a = 1
  undo.push(set('a', 0, 1))
  state.b = 2
  undo.push(set('b', 0, 2))
  expect(undo.peekUndo(1)).toBeUndefined()

  undo.undo()
  expect(state).toEqual({ a: 0, b: 0 })
  undo.redo()
  expect(state).toEqual({ a: 1, b: 2 })
})

test('steps of one field sharing a key undo to the value before the run', () => {
  const undo = new UndoManager()
  const field = { opacity: 1 }
  const drag = (from: number, to: number) => ({
    label: 'Opacity',
    coalesceKey: 'drag',
    forward: () => {
      field.opacity = to
    },
    inverse: () => {
      field.opacity = from
    }
  })
  field.opacity = 0.8
  undo.push(drag(1, 0.8))
  field.opacity = 0.5
  undo.push(drag(0.8, 0.5))
  undo.undo()
  expect(field.opacity).toBe(1)
  undo.redo()
  expect(field.opacity).toBe(0.5)
})
