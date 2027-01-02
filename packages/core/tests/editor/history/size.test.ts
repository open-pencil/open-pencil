import { expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { DEFAULT_HISTORY_LIMIT, DEFAULT_HISTORY_SIZE_LIMIT } from '@open-pencil/scene-graph/undo'

import { retainedSize } from '#core/editor/history/size'

test('the size of plain data follows what it holds, at any depth', () => {
  const text = 'x'.repeat(1000)
  const one = retainedSize({ name: text })
  expect(one).toBeGreaterThan(1000)
  expect(retainedSize({ children: [{ name: text }, { name: text }] })).toBeGreaterThan(2 * one)
  expect(retainedSize(new Map([['key', { name: text }]]))).toBeGreaterThan(one)
  expect(retainedSize({ bytes: new Uint8Array(5000) })).toBeGreaterThan(5000)
  expect(retainedSize([null, undefined, 1, true])).toBeLessThan(100)
})

test('edits that redraw large layers keep fewer steps than small ones, and still undo', () => {
  const editor = createEditor()
  const { graph, undo } = editor
  const pageId = editor.state.currentPageId
  // Each edit replaces a layer holding about a tenth of what the whole history may keep.
  const text = 'x'.repeat(DEFAULT_HISTORY_SIZE_LIMIT / 10)
  const draw = (index: number) => graph.createNode('TEXT', pageId, { name: `${index}`, text })
  const redraw = (index: number) =>
    editor.recordEdit({ label: `Redraw ${index}` }, () => {
      graph.deleteNode(graph.getChildren(pageId)[0].id)
      draw(index)
    })
  try {
    draw(0)
    for (let index = 1; index <= 12; index++) redraw(index)
    const kept = undo.stacks.undo.length
    expect(kept).toBeGreaterThan(1)
    expect(kept).toBeLessThan(12)
    while (undo.canUndo) undo.undo()
    expect(graph.getChildren(pageId).map(({ name }) => name)).toEqual([`${12 - kept}`])

    undo.clear()
    for (let index = 0; index <= DEFAULT_HISTORY_LIMIT; index++) {
      const { id } = graph.getChildren(pageId)[0]
      editor.recordEdit({ label: 'Move' }, () => graph.updateNode(id, { x: index + 1 }))
    }
    expect(undo.stacks.undo).toHaveLength(DEFAULT_HISTORY_LIMIT)
  } finally {
    editor.dispose()
  }
})
