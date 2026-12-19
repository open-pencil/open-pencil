import { expect, test } from 'bun:test'

import { readPageItems, writePageItems } from '#collab/document/page-items'
import * as Y from 'yjs'

test('moving the first sibling away keeps a pending page before its neighbour', () => {
  const doc = new Y.Doc()
  try {
    const records = doc.getMap<Y.Map<unknown>>('pageItems')
    const folder = { id: 'F', name: 'Work', parentId: null }
    const [a, p, b] = ['A', 'P', 'B'].map((id) => ({ id, parentId: folder.id }))
    writePageItems(records, [folder, a, p, b])
    const moved = { ...a, parentId: null }
    writePageItems(records, [folder, b, moved])
    expect(readPageItems(records)).toEqual([folder, p, b, moved])
  } finally {
    doc.destroy()
  }
})

test('removing a nested folder promotes pending children in place alongside loaded children', () => {
  const doc = new Y.Doc()
  try {
    const records = doc.getMap<Y.Map<unknown>>('pageItems')
    const outer = { id: 'F', name: 'Outer', parentId: null }
    const inner = { id: 'G', name: 'Inner', parentId: outer.id }
    const [a, b, c, p, q] = ['A', 'B', 'C', 'P', 'Q'].map((id) => ({ id, parentId: outer.id }))
    writePageItems(records, [
      outer,
      a,
      inner,
      ...[p, b, q].map((item) => ({ ...item, parentId: inner.id })),
      c
    ])
    writePageItems(records, [outer, a, b, c])
    expect(readPageItems(records)).toEqual([outer, a, p, b, q, c])
  } finally {
    doc.destroy()
  }
})

test('keeps pending pages both inside and after the last visible folder', () => {
  const doc = new Y.Doc()
  try {
    const records = doc.getMap<Y.Map<unknown>>('pageItems')
    const folder = { id: 'F', name: 'Work', parentId: null }
    const inside = { id: 'P', parentId: 'F' }
    const outside = { id: 'Q', parentId: null }
    writePageItems(records, [folder, inside, outside])
    const renamed = { ...folder, name: 'Drafts' }
    writePageItems(records, [renamed])
    expect(readPageItems(records)).toEqual([renamed, inside, outside])
  } finally {
    doc.destroy()
  }
})

test('renaming a folder keeps the resolved order when pending pages tie with visible siblings', () => {
  const doc = new Y.Doc()
  try {
    const records = doc.getMap<Y.Map<unknown>>('pageItems')
    const folder = { id: 'folder:work', parentId: null, name: 'Work' }
    const pages = ['A', 'B', 'C', 'D'].map((id) => ({ id, parentId: folder.id }))
    writePageItems(records, [folder, ...pages.toReversed()])
    // Concurrent inserts share an index. The room resolves ties by ID, not arrival order.
    for (const page of pages) records.get(page.id)?.set('index', 0)
    expect(readPageItems(records)).toEqual([folder, ...pages])

    const renamed = { ...folder, name: 'Drafts' }
    writePageItems(records, [renamed, pages[0], pages[3]])
    expect(readPageItems(records)).toEqual([renamed, ...pages])
  } finally {
    doc.destroy()
  }
})
