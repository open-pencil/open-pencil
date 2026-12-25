import { expect, test } from 'bun:test'

import type { Editor } from '@open-pencil/core'
import { openTestEditor } from '@open-pencil/test-support/editor'

import { followCanvas, hoverHandles } from '#vue/shared/input/handles/hover'

let editor: Editor

/** A board with a selected square and the pointer resting on its right quick-add handle. */
function restOnHandle() {
  editor = openTestEditor()
  editor.setDocumentKind('board')
  const { id } = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, {
    width: 200,
    height: 200
  })
  editor.select([id])
  const pointer = { cx: 220, cy: 100, sx: 220, sy: 100 }
  hoverHandles(editor, pointer)
  expect(editor.state.quickAddHover?.active).toBe(true)
  return pointer
}

test('a canvas moving under a resting pointer moves its canvas point and its handle', () => {
  const pointer = restOnHandle()
  editor.state.panX = 300
  expect(followCanvas(editor, pointer, false, 'pointer')).toBe(true)
  expect(pointer).toEqual({ cx: -80, cy: 100, sx: 220, sy: 100 })
  expect(editor.state.quickAddHover?.active ?? false).toBe(false)
  // Off the handle: another cursor shown there, such as an edge's, is worked out again too.
  expect(followCanvas(editor, pointer, false, null)).toBe(false)
  expect(followCanvas(editor, pointer, false, 'ew-resize')).toBe(true)
  editor.state.panX = 0
  expect(followCanvas(editor, pointer, false, null)).toBe(true)
  expect(editor.state.quickAddHover?.active).toBe(true)
})

test('a canvas that moves once the connector tool is taken away lets go of the handle', () => {
  const pointer = restOnHandle()
  editor.setHostRestrictions({ tools: new Set(['SELECT', 'HAND']) })
  expect(followCanvas(editor, pointer, false, 'pointer')).toBe(true)
  expect(editor.state.quickAddHover).toBeNull()
})

test('a canvas that only pans, as in Play, brings no handle out', () => {
  const pointer = restOnHandle()
  hoverHandles(editor, null)
  editor.state.canvasView = {
    id: 'play',
    revision: 1,
    motion: { startedAt: 0, pausedAt: null, started: false }
  }
  expect(followCanvas(editor, pointer, false, 'pointer')).toBe(false)
  expect(editor.state.quickAddHover).toBeNull()
})
