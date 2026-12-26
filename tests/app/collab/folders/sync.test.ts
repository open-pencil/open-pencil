import { expect, test } from 'bun:test'

import { createPageFolder, getPageTree, movePageItem, removePageFolder } from '@open-pencil/core'
import { OPEN_PENCIL_PLUGIN_DATA, readPluginData } from '@open-pencil/scene-graph/plugin-data'
import { createDeferred } from '@open-pencil/std/async'

import { withRoom } from '#tests/helpers/collab/theme-room'

test('renaming a folder while its new canvas is in transit keeps the page in place', async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const first = host.graph.getPages()[0].id
    const folder = host.createPageFolder('Work', null, 0, [first])
    await settle()
    const page = host.graph.addPage('Draft')
    host.movePageItem(page.id, folder, 0)
    // Delivery of the outline is queued immediately; the layer batch is sent on flush.
    await Promise.resolve()
    expect(guest.graph.getNode(page.id)).toBeUndefined()
    const root = guest.graph.getNode(guest.graph.rootId)
    expect(readPluginData(root?.pluginData, OPEN_PENCIL_PLUGIN_DATA.pageFolders)).toContainEqual({
      id: page.id,
      parentId: folder
    })
    guest.renamePageFolder(folder, 'Renamed')
    await settle()
    for (const peer of [host, guest]) {
      const tree = peer.getPageTree()
      expect(tree[0]).toMatchObject({ id: folder, name: 'Renamed' })
      expect(tree[1]).toMatchObject({ id: page.id, parentId: folder, index: 0 })
    }
  })
})

test('a document setting arriving before a new canvas preserves its folder', async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const page = host.graph.addPage('Draft')
    const folder = createPageFolder(host.graph, 'Work', null, 1, [page.id])
    host.setFigCompression('smallest')
    await settle()

    expect(guest.figCompression()).toBe('smallest')
    expect(getPageTree(guest.graph).find((item) => item.id === page.id)?.parentId).toBe(folder)
    guest.deletePage(page.id)
    await settle()
    expect(host.graph.getNode(page.id)).toBeUndefined()
    const root = host.graph.getNode(host.graph.rootId)
    const outline = readPluginData(root?.pluginData, OPEN_PENCIL_PLUGIN_DATA.pageFolders)
    expect(outline?.map((item) => item.id)).toEqual([host.graph.getPages()[0].id, folder])
    expect(getPageTree(guest.graph)).toEqual(getPageTree(host.graph))
  })
})

test('undoing a page deletion returns the page and its layers to its folder on both peers', async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const page = host.graph.addPage('Draft').id
    const layer = host.graph.createNode('RECTANGLE', page, { name: 'Kept' }).id
    const folder = host.createPageFolder('Work', null, 0, [page])
    await settle()
    const before = getPageTree(host.graph)
    guest.deletePage(page)
    await settle()
    expect(host.graph.getNode(page)).toBeUndefined()

    guest.undo.undo()
    await settle()
    for (const peer of [host, guest]) {
      expect(getPageTree(peer.graph)).toEqual(before)
      expect(getPageTree(peer.graph)[1]).toMatchObject({ id: page, parentId: folder })
      expect(peer.graph.getNode(layer)?.parentId).toBe(page)
    }
  })
})

test('first concurrent grouping keeps each page in the folder chosen by its peer', async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const a = host.graph.getPages()[0].id
    const b = host.graph.addPage('B').id
    await settle()
    const f = createPageFolder(host.graph, 'F', null, 0, [a])
    const g = createPageFolder(guest.graph, 'G', null, 1, [b])
    await settle()
    for (const peer of [host, guest]) {
      const tree = getPageTree(peer.graph)
      expect(tree.find((item) => item.id === a)?.parentId).toBe(f)
      expect(tree.find((item) => item.id === b)?.parentId).toBe(g)
    }
  })
})

test('rolling back an open local edit leaves the remote folder on both peers', async () => {
  await withRoom(async ({ host, guest, settle, ids }) => {
    const release = createDeferred<undefined>()
    const edit = host.recordEditAsync({ label: 'Local' }, async () => {
      host.graph.updateNode(ids.card, { x: 20 })
      await release.promise
      throw new Error('Rollback')
    })
    const folder = createPageFolder(guest.graph, 'Shared')
    await settle()
    release.resolve(undefined)
    await expect(edit).rejects.toThrow('Rollback')
    await settle()
    for (const peer of [host, guest])
      expect(getPageTree(peer.graph).some((item) => item.id === folder)).toBe(true)
  })
})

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
