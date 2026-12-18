import { afterEach, describe, expect, test } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'

const editors: Editor[] = []
afterEach(() => editors.splice(0).forEach((editor) => editor.dispose()))

function setup() {
  const editor = createEditor()
  editors.push(editor)
  return editor
}

function renameOptions(replacement: string, match = '', startNumber = 1) {
  return { match, replacement, startNumber }
}

describe('selection semantics', () => {
  // Figma desktop 126: a layer and its own ancestor are never selected together.
  test('a plain selection keeps the outermost of nested layers', () => {
    const editor = setup()
    const pageId = editor.state.currentPageId
    const frame = editor.graph.createNode('FRAME', pageId, { name: 'Frame' })
    const child = editor.graph.createNode('RECTANGLE', frame.id, { name: 'Child' })
    editor.select([child.id, frame.id])
    expect(editor.state.selectedIds).toEqual(new Set([frame.id]))
  })

  test('selecting the same layers again keeps the selection, so nothing reading it reruns', () => {
    const editor = setup()
    const pageId = editor.state.currentPageId
    const first = editor.graph.createNode('RECTANGLE', pageId, { name: 'First' })
    const second = editor.graph.createNode('RECTANGLE', pageId, { name: 'Second' })
    const changes: string[][] = []
    editor.onEditorEvent('selection:changed', (selected) => changes.push(selected))

    editor.select([first.id, second.id])
    const selection = editor.state.selectedIds
    editor.select([first.id, second.id])
    expect(editor.state.selectedIds).toBe(selection)

    editor.select([second.id, first.id])
    expect(editor.state.selectedIds).not.toBe(selection)
    expect(changes).toEqual([
      [first.id, second.id],
      [second.id, first.id]
    ])
  })

  test('adding a layer replaces its selected ancestors and descendants', () => {
    const editor = setup()
    const pageId = editor.state.currentPageId
    const frame = editor.graph.createNode('FRAME', pageId, { name: 'Frame' })
    const child = editor.graph.createNode('RECTANGLE', frame.id, { name: 'Child' })
    const other = editor.graph.createNode('RECTANGLE', pageId, { name: 'Other' })
    editor.select([frame.id, other.id])
    editor.select([child.id], true)
    expect(editor.state.selectedIds).toEqual(new Set([other.id, child.id]))
    editor.select([frame.id], true)
    expect(editor.state.selectedIds).toEqual(new Set([other.id, frame.id]))
    editor.select([frame.id], true)
    expect(editor.state.selectedIds).toEqual(new Set([other.id]))
  })

  test('selectInverse selects unselected top-level layers', () => {
    const editor = setup()
    const pageId = editor.state.currentPageId
    const first = editor.graph.createNode('RECTANGLE', pageId, { name: 'First' })
    const second = editor.graph.createNode('RECTANGLE', pageId, { name: 'Second' })
    const third = editor.graph.createNode('RECTANGLE', pageId, { name: 'Third' })
    editor.select([second.id])

    editor.selectInverse()

    expect(editor.state.selectedIds).toEqual(new Set([first.id, third.id]))
  })

  test('renameSelected applies one name and supports undo', () => {
    const editor = setup()
    const pageId = editor.state.currentPageId
    const first = editor.graph.createNode('RECTANGLE', pageId, { name: 'First' })
    const second = editor.graph.createNode('ELLIPSE', pageId, { name: 'Second' })
    editor.select([first.id, second.id])

    editor.renameSelected(renameOptions('Shared name'))
    expect(editor.graph.getNode(first.id)?.name).toBe('Shared name')
    expect(editor.graph.getNode(second.id)?.name).toBe('Shared name')

    editor.undoAction()
    expect(editor.graph.getNode(first.id)?.name).toBe('First')
    expect(editor.graph.getNode(second.id)?.name).toBe('Second')
  })

  test('renameSelected supports matching, current names, and numbered sequences', () => {
    const editor = setup()
    const pageId = editor.state.currentPageId
    const first = editor.graph.createNode('RECTANGLE', pageId, { name: 'Icon/Home' })
    const second = editor.graph.createNode('RECTANGLE', pageId, { name: 'Icon/Search' })
    editor.select([first.id, second.id])

    editor.renameSelected(renameOptions('Image/', '^Icon/'))
    expect(editor.graph.getNode(first.id)?.name).toBe('Image/Home')
    expect(editor.graph.getNode(second.id)?.name).toBe('Image/Search')

    editor.renameSelected(renameOptions('$nn $&', '', 7))
    expect(editor.graph.getNode(first.id)?.name).toBe('07 Image/Home')
    expect(editor.graph.getNode(second.id)?.name).toBe('08 Image/Search')

    editor.undoAction()
    editor.renameSelected(renameOptions('$NN $&', '', 7))
    expect(editor.graph.getNode(first.id)?.name).toBe('08 Image/Home')
    expect(editor.graph.getNode(second.id)?.name).toBe('07 Image/Search')
  })

  test('renameSelected rejects invalid regular expressions', () => {
    const editor = setup()
    const node = editor.graph.createNode('RECTANGLE', editor.state.currentPageId, { name: 'Home' })
    editor.select([node.id])

    const preview = editor.previewRenameSelected(renameOptions('Icon', '['))
    editor.renameSelected(renameOptions('Icon', '['))

    expect(preview.error).toBe('invalid-pattern')
    expect(editor.graph.getNode(node.id)?.name).toBe('Home')
    expect(editor.undo.canUndo).toBe(false)
  })

  test('blank results restore readable default names', () => {
    const editor = setup()
    const componentSet = editor.graph.createNode('COMPONENT_SET', editor.state.currentPageId, {
      name: 'Custom'
    })
    editor.select([componentSet.id])

    editor.renameSelected(renameOptions(''))

    expect(editor.graph.getNode(componentSet.id)?.name).toBe('Component set')
  })
})
