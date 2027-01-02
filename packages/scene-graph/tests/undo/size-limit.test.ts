import { expect, test } from 'bun:test'

import type { UndoManager } from '@open-pencil/scene-graph/undo'
import { createValueHistory, setValue, type ValueChange } from '@open-pencil/test-support/undo'

/** A history of at most 100 bytes, where a change takes as many as the value it sets. */
function sizedHistory() {
  return createValueHistory({ sizeOf: ({ to }) => to, sizeLimit: 100 })
}

const labels = (undo: UndoManager<ValueChange>) => undo.stacks.undo.map(({ label }) => label)

test('forgets the oldest steps once the history outgrows its size limit', () => {
  const { undo, state } = sizedHistory()
  undo.push(setValue(state, 'a', 40))
  undo.push(setValue(state, 'b', 60))
  expect(labels(undo)).toEqual(['a', 'b'])
  undo.push(setValue(state, 'c', 30))
  expect(labels(undo)).toEqual(['b', 'c'])
})

test('keeps the newest step even when it alone is over the limit', () => {
  const { undo, state } = sizedHistory()
  undo.push(setValue(state, 'a', 10))
  undo.push(setValue(state, 'huge', 500))
  expect(labels(undo)).toEqual(['huge'])
  undo.undo()
  expect(state).toEqual({ a: 10, huge: 0 })
  undo.redo()
  expect(state).toEqual({ a: 10, huge: 500 })
})

test('counts changes that join the newest step, by a coalesce key or as caused by it', () => {
  const { undo, state } = sizedHistory()
  undo.push(setValue(state, 'a', 30))
  undo.push(setValue(state, 'b', 40, 'Drag', 'drag'))
  undo.push(setValue(state, 'c', 40, 'Drag', 'drag'))
  expect(labels(undo)).toEqual(['Drag'])

  undo.push(setValue(state, 'd', 10))
  expect(labels(undo)).toEqual(['Drag', 'd'])
  undo.extendLastStep(setValue(state, 'e', 20))
  expect(labels(undo)).toEqual(['d'])
})

test('a history loaded back keeps the newest steps that fit beside Redo', () => {
  const source = createValueHistory()
  for (const key of ['a', 'b', 'c', 'd']) source.undo.push(setValue(source.state, key, 40))
  source.undo.undo()

  const { undo } = sizedHistory()
  undo.load(source.undo.stacks)
  expect(labels(undo)).toEqual(['c'])
  expect(undo.redoLabel).toBe('d')
})

test('a change joining the newest step forgets the Redo steps furthest away once they do not fit', () => {
  const { undo, state } = sizedHistory()
  for (const key of ['a', 'b', 'c', 'd']) undo.push(setValue(state, key, 20))
  undo.undo()
  undo.undo()
  undo.extendLastStep(setValue(state, 'e', 50))
  expect(labels(undo)).toEqual(['b'])
  expect(undo.stacks.redo.map(({ label }) => label)).toEqual(['c'])

  undo.redo()
  expect(state).toEqual({ a: 20, b: 20, c: 20, d: 0, e: 50 })
  expect(undo.canRedo).toBe(false)
})

test('a step larger than the limit can still be redone in a history loaded back', () => {
  const source = sizedHistory()
  source.undo.push(setValue(source.state, 'huge', 500))
  source.undo.undo()

  const { undo } = sizedHistory()
  undo.load(source.undo.stacks)
  expect(undo.redoLabel).toBe('huge')
})

test('the current step is the newest one trimmed once every step left is undone', () => {
  const { undo, state } = sizedHistory()
  expect(undo.currentStepId).toBeUndefined()
  undo.push(setValue(state, 'a', 60))
  const trimmed = undo.currentStepId
  expect(trimmed).toBeString()
  undo.push(setValue(state, 'b', 60))
  expect(undo.currentStepId).not.toBe(trimmed)

  undo.undo()
  expect(undo.canUndo).toBe(false)
  expect(undo.currentStepId).toBe(trimmed)

  const copy = sizedHistory()
  copy.undo.load(structuredClone(undo.stacks))
  expect(copy.undo.currentStepId).toBe(trimmed)
  undo.clear()
  expect(undo.currentStepId).toBeUndefined()
})

test('a step redo records again is measured again', () => {
  const sizes = { grown: 20 }
  const { undo, state } = createValueHistory({
    sizeOf: ({ key, to }) => (key === 'b' ? sizes.grown : to),
    sizeLimit: 100
  })
  undo.push(setValue(state, 'a', 60))
  undo.push(setValue(state, 'b', 20))
  undo.undo()
  sizes.grown = 90
  undo.redo()
  expect(labels(undo)).toEqual(['b'])
})
