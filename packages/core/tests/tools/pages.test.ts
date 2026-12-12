import { expect, test } from 'bun:test'

import { getTool, setupToolTest } from '#core-tests/helpers/tools'

test('page tools group, nest and promote children in sibling order', () => {
  const { figma } = setupToolTest()
  const first = figma.currentPage
  const run = (name: string, args: Record<string, unknown> = {}) =>
    getTool(name).execute(figma, args)
  const { folder_id: outer } = run('create_page_folder', {
    name: 'Outer',
    page_ids: [first.id]
  }) as { folder_id: string }
  const { folder_id: inner } = run('create_page_folder', {
    name: 'Inner',
    parent_id: outer,
    index: 0
  }) as { folder_id: string }
  run('rename_page_folder', { folder_id: inner, name: 'Drafts' })
  const { id } = run('create_page', { name: 'New', folder_id: outer, index: 1 }) as { id: string }
  run('move_page_item', { item_id: inner, parent_id: outer, index: 1 })
  run('remove_page_folder', { folder_id: outer })
  run('move_page_item', { item_id: first.id, parent_id: inner })
  expect(run('list_page_tree')).toEqual({
    items: [
      { kind: 'page', page_id: id, name: 'New', parent_id: null, index: 0, depth: 0 },
      { kind: 'folder', folder_id: inner, name: 'Drafts', parent_id: null, index: 1, depth: 0 },
      { kind: 'page', page_id: first.id, name: first.name, parent_id: inner, index: 0, depth: 1 }
    ]
  })
  expect(figma.currentPage.id).toBe(first.id)
})

test('page tools reject a layer as a folder without changing the outline', () => {
  const { figma } = setupToolTest()
  const parent_id = figma.createFrame().id
  const run = (name: string, args: Record<string, unknown> = {}) =>
    getTool(name).execute(figma, args)
  const before = run('list_page_tree')
  expect(() => run('create_page_folder', { name: 'Drafts', parent_id })).toThrow('folder')
  expect(() => run('move_page_item', { item_id: figma.currentPage.id, parent_id })).toThrow(
    'folder'
  )
  expect(run('list_page_tree')).toEqual(before)
})

test('create_page appends by default and refuses invalid placement without adding a page', () => {
  const { figma } = setupToolTest()
  const create = getTool('create_page')
  const first = figma.currentPage.id
  const second = create.execute(figma, { name: 'Next' }) as { id: string; name: string }
  expect(second).toEqual({ id: expect.any(String), name: 'Next' })
  for (const placement of [{ folder_id: first }, { index: -1 }, { index: 0.5 }, { index: 3 }]) {
    expect(() => create.execute(figma, { name: 'Invalid', ...placement })).toThrow()
  }
  const front = create.execute(figma, { name: 'Front', index: 0 }) as { id: string }
  expect(figma.root.children.map((page) => page.id)).toEqual([front.id, first, second.id])
})
