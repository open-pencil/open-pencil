import { afterEach, expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'

const opened: ReturnType<typeof createEditor>[] = []

afterEach(() => {
  for (const editor of opened.splice(0)) editor.dispose()
})

function setup() {
  const editor = createEditor({ getViewportSize: () => ({ width: 800, height: 600 }) })
  opened.push(editor)
  const a = editor.state.currentPageId
  const b = editor.graph.addPage('B').id
  const c = editor.graph.addPage('C').id
  return { editor, a, b, c }
}

test('grouping and moving a folder reorder the real pages without switching canvases', () => {
  const { editor, a, b, c } = setup()
  const folder = editor.createPageFolder('Design', null, 0, [b, c])
  const nested = editor.createPageFolder('Draft', folder, 1)
  editor.movePageItem(c, nested, 0)
  expect(
    editor.getPageTree().map(({ id, parentId, index, depth }) => [id, parentId, index, depth])
  ).toEqual([
    [folder, null, 0, 0],
    [b, folder, 0, 1],
    [nested, folder, 1, 1],
    [c, nested, 0, 2],
    [a, null, 1, 0]
  ])
  const pages = () => editor.graph.getPages().map((page) => page.id)
  expect(pages()).toEqual([b, c, a])
  editor.movePageItem(folder, null, 1)
  expect(pages()).toEqual([a, b, c])
  editor.undo.undo()
  expect(pages()).toEqual([b, c, a])
  expect(editor.getPageTree()[0].id).toBe(folder)
  editor.undo.redo()
  expect(editor.getPageTree()[0].id).toBe(a)
  expect(editor.state.currentPageId).toBe(a)
  editor.removePageFolder(folder)
  expect(editor.getPageTree().map((item) => item.id)).toEqual([a, b, nested, c])
  expect(editor.graph.getNode(c)?.parentId).toBe(editor.graph.rootId)
})

test('invalid placements cannot lose pages or nest folders inside themselves', () => {
  const { editor, a } = setup()
  const parent = editor.createPageFolder('Parent')
  const child = editor.createPageFolder('Child', parent)
  const before = editor.getPageTree()
  expect(() => editor.movePageItem(parent, child, 0)).toThrow()
  expect(() => editor.movePageItem(parent, a, 0)).toThrow()
  expect(() => editor.movePageItem(a, parent, -1)).toThrow()
  expect(() => editor.createPageFolder('Bad', null, 0, [a, a])).toThrow()
  expect(() => editor.renamePageFolder(child, '  ')).toThrow()
  expect(editor.getPageTree()).toEqual(before)
})

test('a folder survives deleting its last page and new ordinary pages appear at the root', () => {
  const { editor, b } = setup()
  const folder = editor.createPageFolder('Drafts', null, 0, [b])
  editor.deletePage(b)
  const page = editor.graph.addPage('New')
  expect(editor.getPageTree()[0]).toMatchObject({ id: folder, name: 'Drafts' })
  expect(editor.getPageTree().at(-1)).toMatchObject({ id: page.id, parentId: null })
  expect(editor.getPageTree().some((item) => item.id === b)).toBe(false)
})
