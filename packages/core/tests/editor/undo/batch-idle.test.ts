import { describe, test, expect } from 'bun:test'

import { createValueHistory, setValue } from '@open-pencil/test-support/undo'

describe('UndoManager idle-timer batching', () => {
  test('rapid pushes inside a batch produce a single undo entry', () => {
    const { undo, state } = createValueHistory()
    undo.beginBatch('drag color')
    for (let i = 1; i <= 10; i++) undo.push(setValue(state, 'value', i, `step ${i}`))
    undo.commitBatch()

    expect(state.value).toBe(10)
    expect(undo.undoLabel).toBe('drag color')

    undo.undo()
    expect(state.value).toBe(0)
    expect(undo.canUndo).toBe(false)
  })

  test('changing batch key flushes the previous batch', () => {
    const { undo, state } = createValueHistory()
    undo.beginBatch('batch A')
    undo.push(setValue(state, 'a', 1))
    undo.push(setValue(state, 'a', 2))
    undo.commitBatch()

    undo.beginBatch('batch B')
    undo.push(setValue(state, 'b', 10))
    undo.commitBatch()

    expect(undo.undoLabel).toBe('batch B')
    undo.undo()
    expect(state.b).toBe(0)

    expect(undo.undoLabel).toBe('batch A')
    undo.undo()
    expect(state.a).toBe(0)
  })

  test('discrete action between batches is separate undo entry', () => {
    const { undo, state } = createValueHistory()
    undo.beginBatch('drag')
    undo.push(setValue(state, 'v', 1))
    undo.push(setValue(state, 'v', 2))
    undo.commitBatch()

    undo.push(setValue(state, 'v', 100, 'add fill'))

    undo.undo()
    expect(state.v).toBe(2)

    undo.undo()
    expect(state.v).toBe(0)
  })

  test('batch redo replays all steps in order', () => {
    const { undo, state, applied } = createValueHistory()
    undo.beginBatch('batch')
    undo.push(setValue(state, 's1', 1))
    undo.push(setValue(state, 's2', 2))
    undo.push(setValue(state, 's3', 3))
    undo.commitBatch()

    undo.undo()
    expect(state).toEqual({ s1: 0, s2: 0, s3: 0 })

    undo.redo()
    expect(state).toEqual({ s1: 1, s2: 2, s3: 3 })
    expect(applied.slice(3)).toEqual(['redo s1', 'redo s2', 'redo s3'])
  })

  test('commitBatch with no entries is a no-op', () => {
    const { undo, state } = createValueHistory()
    undo.push(setValue(state, 'x', 1, 'existing'))

    undo.beginBatch('empty')
    undo.commitBatch()

    expect(undo.undoLabel).toBe('existing')
  })
})
