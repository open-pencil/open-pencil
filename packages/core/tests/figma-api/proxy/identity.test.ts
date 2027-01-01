import { expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'

import { FigmaAPI } from '#core/figma-api'

test('a node held through a delete and its undo is the one a lookup gives', () => {
  const editor = createEditor()
  const figma = new FigmaAPI(editor.graph)
  const held = figma.createRectangle()
  const { id } = held
  editor.recordEdit({ label: 'Script' }, () => held.remove())
  expect(figma.getNodeById(id)).toBeNull()
  editor.undoAction()
  expect(figma.getNodeById(id)).toBe(held)
  expect(figma.currentPage.children.includes(held)).toBe(true)
  editor.dispose()
})
