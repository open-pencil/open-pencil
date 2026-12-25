import { describe, expect, test } from 'bun:test'

import type { Editor } from '@open-pencil/core'
import { openTestEditor } from '@open-pencil/test-support/editor'

let editor: Editor

/** Three rectangles on the page, bottom to top. */
function setup() {
  editor = openTestEditor()
  const page = editor.state.currentPageId
  const [a, b, c] = [0, 1, 2].map(
    (i) =>
      editor.graph.createNode('RECTANGLE', page, { x: i * 100, y: 0, width: 50, height: 50 }).id
  )
  return { page, a, b, c }
}

function node(id: string) {
  const found = editor.graph.getNode(id)
  if (!found) throw new Error('missing layer')
  return found
}

describe('layer state undo', () => {
  test('hiding the selection undoes in one step and redoes', () => {
    const { a, b } = setup()
    editor.select([a, b])
    editor.toggleVisibility()
    expect([node(a).visible, node(b).visible]).toEqual([false, false])
    editor.undo.undo()
    expect([node(a).visible, node(b).visible]).toEqual([true, true])
    editor.undo.redo()
    expect([node(a).visible, node(b).visible]).toEqual([false, false])
  })

  test('locking from the layers panel undoes', () => {
    const { a } = setup()
    editor.toggleNodeLock(a)
    expect(node(a).locked).toBe(true)
    editor.undo.undo()
    expect(node(a).locked).toBe(false)
  })

  test('renaming undoes, and an unchanged name records nothing', () => {
    const { a } = setup()
    const original = node(a).name
    editor.renameNode(a, 'Card')
    editor.renameNode(a, ' Card ')
    editor.undo.undo()
    expect(node(a).name).toBe(original)
    expect(editor.undo.canUndo).toBe(false)
  })

  test('renaming a text layer stops its name following its text, and undo resumes it', () => {
    editor = openTestEditor()
    const { id } = editor.graph.createNode('TEXT', editor.state.currentPageId, { text: 'Hello' })
    editor.renameNode(id, 'Title')
    expect(node(id).autoRename).toBe(false)
    editor.undo.undo()
    expect([node(id).name, node(id).autoRename]).toEqual(['Hello', true])

    editor.select([id])
    editor.renameSelected({ match: '', replacement: 'Heading', startNumber: 1 })
    expect([node(id).name, node(id).autoRename]).toEqual(['Heading', false])
    editor.undo.undo()
    expect([node(id).name, node(id).autoRename]).toEqual(['Hello', true])
    editor.graph.updateNode(id, { text: 'Bye' })
    expect(node(id).name).toBe('Bye')
  })

  test('moving to another page undoes back to each layer’s place in the stack', () => {
    const { page, a, b, c } = setup()
    const other = editor.addPage('Other')
    editor.select([a, c])
    editor.moveToPage(other)
    expect(node(page).childIds).toEqual([b])
    editor.undo.undo()
    expect(node(page).childIds).toEqual([a, b, c])
    expect(node(c).x).toBe(200)
    editor.undo.redo()
    expect(node(other).childIds).toEqual([a, c])
  })

  test('moving out of an auto layout frame shrinks a hugging parent, and undo grows it back', () => {
    editor = openTestEditor()
    const page = editor.state.currentPageId
    const row = editor.graph.createNode('FRAME', page, {
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG'
    })
    const kept = editor.graph.createNode('RECTANGLE', row.id, { width: 40, height: 40 }).id
    const moved = editor.graph.createNode('RECTANGLE', row.id, { width: 60, height: 40 }).id
    editor.runLayoutForNode(row.id)
    expect(node(row.id).width).toBe(100)

    const other = editor.addPage('Other')
    editor.select([moved])
    editor.moveToPage(other)
    expect(node(row.id).width).toBe(40)

    editor.undo.undo()
    expect(node(row.id).childIds).toEqual([kept, moved])
    expect(node(row.id).width).toBe(100)
    expect(node(moved).x).toBe(40)
  })
})
