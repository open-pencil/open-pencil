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

test('undo after deleting a page brings that page back into its folder, not an earlier edit', () => {
  const { editor, a, b, c } = setup()
  const folder = editor.createPageFolder('Drafts', null, 0, [b, c])
  const layer = editor.graph.createNode('RECTANGLE', b, { name: 'Kept' }).id
  const added = editor.addPage('Added')
  const before = editor.getPageTree()
  editor.deletePage(b)
  const after = editor.getPageTree()
  expect(after.some((item) => item.id === b)).toBe(false)

  editor.undo.undo()
  expect(editor.getPageTree()).toEqual(before)
  expect(editor.getPageTree()[1]).toMatchObject({ id: b, parentId: folder })
  expect(editor.graph.getNode(layer)?.parentId).toBe(b)
  expect(editor.graph.getNode(added)?.name).toBe('Added')

  editor.undo.redo()
  expect(editor.getPageTree()).toEqual(after)
  expect(editor.graph.getNode(layer)).toBeUndefined()
  expect(editor.graph.getNode(a)?.type).toBe('CANVAS')
})

test('undo after deleting a page returns a main component other pages use', () => {
  const { editor, a, b } = setup()
  const main = editor.graph.createNode('COMPONENT', b, { name: 'Button' }).id
  const instance = editor.graph.createInstance(main, a)
  if (!instance) throw new Error('Missing instance')
  editor.deletePage(b)
  expect(editor.graph.getNode(main)?.parentId).not.toBe(b)

  editor.undo.undo()
  expect(editor.graph.getNode(main)).toMatchObject({ parentId: b, deletedFrom: [] })
  expect(editor.graph.getNode(instance.id)?.componentId).toBe(main)
})

test('undo after renaming a page restores its name rather than removing the page', () => {
  const { editor } = setup()
  const page = editor.addPage('Added')
  editor.renamePage(page, 'Renamed')
  editor.undo.undo()
  expect(editor.graph.getNode(page)?.name).toBe('Added')
  editor.undo.redo()
  expect(editor.graph.getNode(page)?.name).toBe('Renamed')
})
