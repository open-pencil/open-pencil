import { expect, test } from 'bun:test'

import { cancelMove, duplicateAndDrag, handleMoveMove } from '#vue/shared/input/move/drag'
import { createSelectionMoveDrag } from '#vue/shared/input/select/move'

import { createMoveHarness } from './harness'

function startMove(alt: boolean) {
  const harness = createMoveHarness()
  const { editor, page, node } = harness
  const rect = node('RECTANGLE', page, { x: 10, y: 10 })
  editor.select([rect.id])
  const move = createSelectionMoveDrag(30, 30, 30, 30, editor, alt)
  if (move.type !== 'move') throw new Error('Expected a move drag')
  handleMoveMove(move, 130, 80, 130, 80, editor)
  return { ...harness, rect, move }
}

test('a cancelled move puts the layer back and records nothing', () => {
  const { editor, rect, move } = startMove(false)
  expect(editor.graph.getNode(rect.id)?.x).not.toBe(10)

  cancelMove(move, editor)
  expect(editor.graph.getNode(rect.id)).toMatchObject({ x: 10, y: 10 })
  expect(editor.undo.canUndo).toBe(false)
})

test('a cancelled duplicate removes its copies and selects the original again', () => {
  const { editor, page, rect, move } = startMove(true)
  expect(editor.graph.getChildren(page)).toHaveLength(2)

  cancelMove(move, editor)
  expect(editor.graph.getChildren(page).map((child) => child.id)).toEqual([rect.id])
  expect([...editor.state.selectedIds]).toEqual([rect.id])
})

test('a cancelled duplicate of a section leaves the layer it was dragged over', () => {
  const { editor, page, node } = createMoveHarness()
  const section = node('SECTION', page, { width: 60, height: 60 }).id
  const covered = node('RECTANGLE', page, { x: 320, y: 20, width: 20, height: 20 }).id
  editor.select([section])
  const { drag } = duplicateAndDrag(10, 10, 10, 10, editor)
  handleMoveMove(drag, 310, 10, 310, 10, editor)

  cancelMove(drag, editor)
  expect(editor.graph.getNode(page)?.childIds).toEqual([section, covered])
  expect(editor.graph.getAbsolutePosition(covered)).toEqual({ x: 320, y: 20 })
  expect([...editor.state.selectedIds]).toEqual([section])
  expect(editor.undo.canUndo).toBe(false)
})
