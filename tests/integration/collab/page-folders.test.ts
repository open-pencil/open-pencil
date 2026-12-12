import { expect, test } from 'bun:test'

import { createPageFolder, getPageTree, movePageItem, removePageFolder } from '@open-pencil/core'

import { withRoom } from '#tests/helpers/collab/theme-room'

test('peers keep both folders created at the same position before syncing', async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const first = createPageFolder(host.graph, 'First', null, 0)
    const second = createPageFolder(guest.graph, 'Second', null, 0)
    guest.setFigCompression('smallest')
    await settle()

    expect(getPageTree(host.graph).map(({ id }) => id)).toEqual([
      ...[first, second].sort(),
      host.graph.getPages()[0].id
    ])
    expect(getPageTree(guest.graph)).toEqual(getPageTree(host.graph))
    expect(host.figCompression()).toBe('smallest')

    movePageItem(host.graph, first, second)
    movePageItem(guest.graph, second, first)
    await settle()
    const folders = getPageTree(host.graph).filter(({ kind }) => kind === 'folder')
    expect(folders.map(({ id }) => id).sort()).toEqual([first, second].sort())
    expect(getPageTree(guest.graph)).toEqual(getPageTree(host.graph))
  })
})

test('a folder created under a concurrently removed parent survives at the root', async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const parent = createPageFolder(host.graph, 'Parent')
    await settle()
    removePageFolder(host.graph, parent)
    const child = createPageFolder(guest.graph, 'Child', parent)
    await settle()

    expect(getPageTree(host.graph).filter(({ kind }) => kind === 'folder')).toMatchObject([
      { id: child, parentId: null }
    ])
    expect(getPageTree(guest.graph)).toEqual(getPageTree(host.graph))
  })
})

test('peers exchange nested page folders and native page order alongside unrelated settings', async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const [first] = host.graph.getPages()
    const second = host.graph.addPage('Draft')
    const outer = createPageFolder(host.graph, 'Project', null, 0, [first.id])
    const inner = createPageFolder(host.graph, 'Designs', outer, 0)
    guest.setFigCompression('smallest')
    await settle()

    expect(getPageTree(guest.graph)).toEqual(getPageTree(host.graph))
    expect(host.figCompression()).toBe('smallest')

    movePageItem(guest.graph, second.id, inner, 0)
    await settle()
    expect(host.graph.getPages().map((page) => page.id)).toEqual([second.id, first.id])
    expect(getPageTree(host.graph)).toEqual(getPageTree(guest.graph))
    expect(getPageTree(host.graph).find((item) => item.id === second.id)).toMatchObject({
      parentId: inner,
      depth: 2
    })
  })
})
