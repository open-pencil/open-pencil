import { describe, expect, test } from 'bun:test'

import {
  cancelMove,
  duplicateAndDrag,
  handleMoveMove,
  handleMoveUp
} from '#vue/shared/input/move/drag'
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

describe('an Alt drag ends without its copy when the document stops taking edits', () => {
  function startInRow() {
    const { editor, page, node } = createMoveHarness()
    const row = node('FRAME', page, { width: 200, layoutMode: 'HORIZONTAL' }).id
    const card = node('RECTANGLE', row).id
    editor.runLayoutForNode(row)
    editor.select([card])
    const { drag } = duplicateAndDrag(10, 10, 10, 10, editor)
    handleMoveMove(drag, 11, 10, 11, 10, editor)
    const expectNoCopy = () => {
      expect(editor.graph.getNode(row)?.childIds).toEqual([card])
      expect(editor.undo.canUndo).toBe(false)
    }
    return { editor, row, card, drag, expectNoCopy }
  }

  test('by turning read-only', () => {
    const { editor, card, drag, expectNoCopy } = startInRow()
    editor.onEditorEvent('document:read-only-changed', () => cancelMove(drag, editor))
    editor.setReadOnly(true)
    expectNoCopy()
    expect([...editor.state.selectedIds]).toEqual([card])
  })

  test('by the host fixing its layers', () => {
    const { editor, card, drag, expectNoCopy } = startInRow()
    editor.onEditorEvent('document:restrictions-changed', () => cancelMove(drag, editor))
    editor.setHostRestrictions({ layerEdits: 'none' })
    expectNoCopy()
    expect([...editor.state.selectedIds]).toEqual([card])
  })

  test('before a press is released in place in auto layout', () => {
    const { editor, row, card, drag, expectNoCopy } = startInRow()
    const line = { x: 0, y: 0, length: 40, direction: 'VERTICAL' } as const
    editor.setLayoutInsertIndicator({ parentId: row, index: 0, ...line })
    editor.setReadOnly(true)
    handleMoveUp(drag, editor)
    expectNoCopy()
    expect([...editor.state.selectedIds]).toEqual([card])
  })

  test('before a press is released in place on the page', () => {
    const { editor, page, node } = createMoveHarness()
    const card = node('RECTANGLE', page).id
    editor.select([card])
    const { drag } = duplicateAndDrag(10, 10, 10, 10, editor)
    editor.setReadOnly(true)
    handleMoveUp(drag, editor)
    expect(editor.graph.getNode(page)?.childIds).toEqual([card])
    expect([...editor.state.selectedIds]).toEqual([card])
    expect(editor.undo.canUndo).toBe(false)
  })
})
