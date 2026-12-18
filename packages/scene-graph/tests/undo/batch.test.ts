import { expect, test } from 'bun:test'

import { createValueHistory, emptyEntry, setValue } from '@open-pencil/test-support/undo'

test('discarding nested batches preserves committed undo/redo without replay or notifications', () => {
  let changes = 0
  const { undo, state, applied } = createValueHistory({
    onChange: () => {
      changes++
    }
  })
  undo.push(emptyEntry('First'))
  undo.push(emptyEntry('Second'))
  undo.undo()
  undo.beginBatch('Outer')
  undo.push(setValue(state, 'pending', 1))
  undo.beginBatch('Inner')
  undo.push(setValue(state, 'pending', 2))
  undo.discardBatches()
  expect(undo.isBatching).toBe(false)
  expect(applied).toEqual([])
  expect(changes).toBe(3)
  expect(undo.undoLabel).toBe('First')
  expect(undo.redoLabel).toBe('Second')
  undo.commitBatch()
  expect(undo.redo()).toBe('Second')
})

// A picker coalesces its changes into one batch until it goes idle; ⌘Z pressed before that must
// undo those changes, not the edit before them.
test('undo commits an edit still being coalesced and undoes it first', () => {
  const { undo, state, applied } = createValueHistory()
  undo.push(setValue(state, 'earlier', 1))
  undo.beginBatch('Change fill')
  undo.push(setValue(state, 'picker', 1))
  const stop = undo.onBeforeHistory(() => {
    if (undo.isBatching) undo.commitBatch()
  })

  expect(undo.undo()).toBe('Change fill')
  expect(applied).toEqual(['undo picker'])
  stop()
  expect(undo.undo()).toBe('earlier')
})

// The picker's first change in a document with no history yet must still be undoable.
test('a pending batch that will settle counts as undoable', () => {
  const { undo, state } = createValueHistory()
  undo.beginBatch('Change fill')
  undo.push(setValue(state, 'picker', 1))
  expect(undo.canUndo).toBe(false)
  undo.onBeforeHistory(() => {
    if (undo.isBatching) undo.commitBatch()
  })
  expect(undo.canUndo).toBe(true)
  expect(undo.undo()).toBe('Change fill')
})

// An agent's edit lands while a picker is still coalescing: it is a step of its own, after the
// picker's changes so far, rather than part of the picker's step.
test('a step pushed during a settling batch stays its own step, in order', () => {
  const { undo, state } = createValueHistory()
  undo.beginBatch('Change fill')
  undo.push(setValue(state, 'fill', 1))
  undo.onBeforeHistory(() => {
    if (!undo.isBatching) return
    undo.commitBatch()
    undo.beginBatch('Change fill')
  })

  undo.pushStep(setValue(state, 'agent', 1, 'Agent: set_fill'))
  undo.push(setValue(state, 'fill', 2))

  expect(undo.undo()).toBe('Change fill')
  expect(undo.undo()).toBe('Agent: set_fill')
  expect(undo.undo()).toBe('Change fill')
  expect(undo.canUndo).toBe(false)
})

test('a batch is one step whose changes redo in order and undo in reverse', () => {
  const { undo, state, applied } = createValueHistory()
  undo.runBatch('Drag', () => {
    undo.push(setValue(state, 'a', 1))
    undo.runBatch('Inner', () => undo.push(setValue(state, 'b', 2)))
    undo.push(setValue(state, 'c', 3))
  })
  expect(undo.peekUndo()?.changes.map(({ key }) => key)).toEqual(['a', 'b', 'c'])
  expect(undo.undo()).toBe('Drag')
  expect(state).toEqual({ a: 0, b: 0, c: 0 })
  undo.redo()
  expect(state).toEqual({ a: 1, b: 2, c: 3 })
  expect(applied).toEqual(['undo c', 'undo b', 'undo a', 'redo a', 'redo b', 'redo c'])
})

test('a rolled-back batch takes its changes back in reverse and leaves no step', () => {
  let discarded = 0
  const { undo, state, applied } = createValueHistory({
    onDiscard: () => {
      discarded++
    }
  })
  expect(() =>
    undo.runBatch('Drag', () => {
      undo.push(setValue(state, 'a', 1))
      undo.push(setValue(state, 'b', 2))
      throw new Error('boom')
    })
  ).toThrow('boom')
  expect(applied).toEqual(['undo b', 'undo a'])
  expect(state).toEqual({ a: 0, b: 0 })
  expect(undo.canUndo).toBe(false)
  expect(discarded).toBe(1)
})
