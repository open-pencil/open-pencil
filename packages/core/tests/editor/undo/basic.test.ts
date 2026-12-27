import { describe, test, expect } from 'bun:test'

import { createValueHistory, emptyEntry, setValue } from '@open-pencil/test-support/undo'

describe('UndoManager', () => {
  test('initial state', () => {
    const { undo } = createValueHistory()
    expect(undo.canUndo).toBe(false)
    expect(undo.canRedo).toBe(false)
    expect(undo.undoLabel).toBeNull()
    expect(undo.redoLabel).toBeNull()
  })

  test('push records a change already made and enables undo', () => {
    const { undo, state, applied } = createValueHistory()
    undo.push(setValue(state, 'value', 1, 'increment'))
    expect(state.value).toBe(1)
    expect(applied).toEqual([])
    expect(undo.canUndo).toBe(true)
    expect(undo.undoLabel).toBe('increment')
  })

  test('undo applies the before side and returns label', () => {
    const { undo, state } = createValueHistory()
    undo.push(setValue(state, 'value', 1, 'set'))
    const label = undo.undo()
    expect(label).toBe('set')
    expect(state.value).toBe(0)
    expect(undo.canUndo).toBe(false)
    expect(undo.canRedo).toBe(true)
  })

  test('redo applies the after side and returns label', () => {
    const { undo, state } = createValueHistory()
    undo.push(setValue(state, 'value', 1, 'set'))
    undo.undo()
    const label = undo.redo()
    expect(label).toBe('set')
    expect(state.value).toBe(1)
    expect(undo.canRedo).toBe(false)
  })

  test('new action clears redo stack', () => {
    const { undo } = createValueHistory()
    undo.push(emptyEntry('a'))
    undo.undo()
    expect(undo.canRedo).toBe(true)
    undo.push(emptyEntry('b'))
    expect(undo.canRedo).toBe(false)
  })

  test('undo on empty returns null', () => {
    expect(createValueHistory().undo.undo()).toBeNull()
  })

  test('redo on empty returns null', () => {
    expect(createValueHistory().undo.redo()).toBeNull()
  })

  test('clear empties both stacks', () => {
    const { undo } = createValueHistory()
    undo.push(emptyEntry('a'))
    undo.undo()
    undo.clear()
    expect(undo.canUndo).toBe(false)
    expect(undo.canRedo).toBe(false)
  })

  test('history limit drops oldest entries', () => {
    const { undo, state } = createValueHistory({ limit: 2 })
    undo.push(setValue(state, 'val', 1, 'to1'))
    undo.push(setValue(state, 'val', 2, 'to2'))
    undo.push(setValue(state, 'val', 3, 'to3'))

    expect(undo.undoLabel).toBe('to3')
    expect(undo.stacks.undo.map(({ label }) => label)).toEqual(['to2', 'to3'])
    undo.undo()
    undo.undo()
    expect(state.val).toBe(1)
    expect(undo.undo()).toBeNull()
  })

  test('batch combines into single entry', () => {
    const { undo, state, applied } = createValueHistory()
    undo.beginBatch('batch')
    undo.push(setValue(state, 'a', 1))
    undo.push(setValue(state, 'b', 2))
    undo.commitBatch()
    expect(undo.undoLabel).toBe('batch')

    undo.undo()
    expect(applied).toEqual(['undo b', 'undo a'])
  })

  test('runBatch commits on success', () => {
    const { undo, state, applied } = createValueHistory()
    undo.runBatch('batch', () => {
      undo.push(setValue(state, 'a', 1))
      undo.push(setValue(state, 'b', 2))
    })
    expect(undo.undoLabel).toBe('batch')
    undo.undo()
    expect(applied).toEqual(['undo b', 'undo a'])
  })

  test('runBatch rolls back on throw', () => {
    const { undo, state } = createValueHistory()
    expect(() =>
      undo.runBatch('batch', () => {
        undo.push(setValue(state, 'a', 1))
        throw new Error('boom')
      })
    ).toThrow('boom')
    expect(state.a).toBe(0)
    expect(undo.canUndo).toBe(false)
  })

  test('nested batches commit as a single outer entry', () => {
    const { undo, state, applied } = createValueHistory()
    undo.runBatch('outer', () => {
      undo.push(setValue(state, 'a', 1))
      undo.runBatch('inner', () => undo.push(setValue(state, 'b', 2)))
    })
    expect(undo.undoLabel).toBe('outer')
    undo.undo()
    expect(applied).toEqual(['undo b', 'undo a'])
  })

  test('empty batch commits nothing', () => {
    const { undo } = createValueHistory()
    undo.beginBatch('empty')
    undo.commitBatch()
    expect(undo.canUndo).toBe(false)
  })

  test('multiple undo/redo', () => {
    const { undo, state } = createValueHistory()
    undo.push(setValue(state, 'val', 1, 'to1'))
    undo.push(setValue(state, 'val', 2, 'to2'))
    undo.push(setValue(state, 'val', 3, 'to3'))

    undo.undo()
    expect(state.val).toBe(2)
    undo.undo()
    expect(state.val).toBe(1)
    undo.redo()
    expect(state.val).toBe(2)
    undo.redo()
    expect(state.val).toBe(3)
  })
})
