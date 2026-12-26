import { expect, test } from 'bun:test'

import { createEditor } from '@open-pencil/core'
import { FigmaAPI } from '@open-pencil/core/figma-api'

import { restoredPageOutline, type PageOutline } from '#core/editor/history/page/outline'

const folder = (id: string, parentId: string | null = null, name = id) => ({ id, parentId, name })
const page = (id: string, parentId: string | null = null) => ({ id, parentId })

/** Undoes the edit from `before` to `after` over `live`, once its canvases are back. */
function undone(before: PageOutline, after: PageOutline, live: PageOutline, moved?: string[]) {
  const listed = new Set(live.map((item) => item.id))
  const back = before.filter(
    ({ id, name }) => name === undefined && !listed.has(id) && !after.some((item) => item.id === id)
  )
  return restoredPageOutline({
    live: [...live, ...back.map(({ id }) => page(id))],
    recorded: before,
    other: after,
    moved
  })
}

test('with nothing changed since, an edit goes back to exactly what it recorded', () => {
  const before = [folder('f'), page('a', 'f'), folder('g', 'f'), page('b', 'g'), page('c')]
  const edits: PageOutline[] = [
    [page('a'), folder('g'), page('b', 'g'), page('c')],
    [folder('f'), folder('g', 'f'), page('b', 'g'), page('a', 'f'), page('c')],
    [page('c'), folder('f', null, 'renamed'), page('a', 'f'), folder('g', 'f'), page('b', 'g')],
    [folder('f'), page('a', 'f'), folder('g', 'f'), page('c')],
    [folder('g'), page('b', 'g'), folder('f', 'g'), page('a', 'f'), page('c')]
  ]
  for (const after of edits) {
    expect(undone(before, after, after)).toEqual(before)
    expect(undone(after, before, before)).toEqual(after)
  }
})

test('undoing a move keeps the order and names someone else gave the rest', () => {
  const before = [page('a'), page('b'), folder('f'), page('c', 'f')]
  const after = [page('b'), folder('f'), page('c', 'f'), page('a', 'f')]
  const live = [folder('f', null, 'Theirs'), page('c', 'f'), page('a', 'f'), page('b')]
  expect(undone(before, after, live)).toEqual([
    page('a'),
    folder('f', null, 'Theirs'),
    page('c', 'f'),
    page('b')
  ])
})

test('undoing a swap moves the page the edit moved, not the one someone else moved since', () => {
  const before = [folder('f'), page('a', 'f'), page('b', 'f'), folder('g')]
  const after = [folder('f'), page('b', 'f'), page('a', 'f'), folder('g')]
  const live = [folder('f'), page('b', 'f'), folder('g'), page('a', 'g')]
  expect(undone(before, after, live, ['b'])).toEqual(live)
})

test('undo does not bring back a folder someone else removed, nor nest folders in a cycle', () => {
  const removed = undone(
    [folder('f'), folder('g')],
    [folder('f', null, 'x'), folder('g')],
    [folder('g')]
  )
  expect(removed).toEqual([folder('g')])
  const moved = undone(
    [folder('f'), folder('g', 'f')],
    [folder('f'), folder('g')],
    [folder('g'), folder('f', 'g')]
  )
  expect(moved).toEqual([folder('g'), folder('f', 'g')])
})

test('a page an agent removes returns to its folder on undo', () => {
  const editor = createEditor()
  const id = editor.graph.addPage('Draft').id
  const parent = editor.createPageFolder('Work', null, 0, [id])
  const before = editor.getPageTree()
  const api = new FigmaAPI(editor.graph)
  editor.recordEdit({ label: 'Agent' }, () => api.getNodeById(id)?.remove())
  editor.renamePageFolder(parent, 'Renamed')
  editor.undo.undo()
  editor.undo.undo()
  expect(editor.getPageTree()).toEqual(before)
  editor.dispose()
})

test('redo of the edit that made the first folder keeps the place of every page', () => {
  const editor = createEditor()
  editor.graph.addPage('B')
  const last = editor.graph.addPage('C').id
  const added = editor.addPage('Added')
  editor.movePage(added, 1)
  editor.createPageFolder('Work', null, 0, [last])
  const after = editor.getPageTree()
  while (editor.undo.canUndo) editor.undo.undo()
  while (editor.undo.canRedo) editor.undo.redo()
  expect(editor.getPageTree()).toEqual(after)
  editor.dispose()
})

test('undo and redo of removing the last folder keep the order of pages', () => {
  const editor = createEditor()
  const second = editor.graph.addPage('B').id
  editor.graph.addPage('C')
  const folder = editor.createPageFolder('Work', null, 1, [second])
  const before = editor.getPageTree()
  editor.removePageFolder(folder)
  const added = editor.addPage('Added')
  editor.movePage(added, 1)
  const after = editor.getPageTree()
  for (let step = 0; step < 3; step++) editor.undo.undo()
  expect(editor.getPageTree()).toEqual(before)
  for (let step = 0; step < 3; step++) editor.undo.redo()
  expect(editor.getPageTree()).toEqual(after)
  editor.dispose()
})
