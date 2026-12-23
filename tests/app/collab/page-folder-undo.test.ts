import { expect, test } from 'bun:test'

import type { EditorStore } from '@/app/editor/active-store'

import { withRoom } from '#tests/helpers/collab/theme-room'

/** Each row as its parent's name and its own, in panel order. */
function rows(store: EditorStore): string[] {
  const tree = store.getPageTree()
  const names = new Map(tree.map((item) => [item.id, item.name]))
  return tree.map(({ parentId, name }) => (parentId ? `${names.get(parentId)}/${name}` : name))
}

test('undoing a folder rename keeps a folder someone else created since', async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const folder = host.createPageFolder('Work')
    await settle()
    host.renamePageFolder(folder, 'Renamed')
    await settle()
    const page = guest.graph.getPages()[0].id
    guest.createPageFolder('Theirs', null, 0, [page])
    await settle()

    host.undo.undo()
    await settle()
    for (const peer of [host, guest])
      expect(rows(peer)).toEqual(['Theirs', 'Theirs/Page 1', 'Work'])
    host.undo.redo()
    await settle()
    for (const peer of [host, guest])
      expect(rows(peer)).toEqual(['Theirs', 'Theirs/Page 1', 'Renamed'])
  })
})

test('undoing the first folder keeps a folder someone else created since', async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const [first] = host.graph.getPages()
    const second = host.graph.addPage('Second').id
    await settle()
    host.createPageFolder('Mine', null, 0, [first.id])
    await settle()
    guest.createPageFolder('Theirs', null, 1, [second])
    await settle()

    host.undo.undo()
    await settle()
    for (const peer of [host, guest])
      expect(rows(peer)).toEqual(['Page 1', 'Theirs', 'Theirs/Second'])
  })
})

test('undoing a page deletion returns it to a folder someone else renamed since', async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const page = host.graph.addPage('Draft').id
    const folder = host.createPageFolder('Work', null, 0, [page])
    await settle()
    host.deletePage(page)
    await settle()
    guest.renamePageFolder(folder, 'Renamed')
    await settle()

    host.undo.undo()
    await settle()
    for (const peer of [host, guest])
      expect(rows(peer)).toEqual(['Renamed', 'Renamed/Draft', 'Page 1'])
  })
})

test('undoing a folder creation leaves a page someone else put in it since', async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const page = host.graph.addPage('Draft').id
    await settle()
    const folder = host.createPageFolder('Work', null, 0)
    await settle()
    guest.movePageItem(page, folder)
    await settle()

    host.undo.undo()
    await settle()
    for (const peer of [host, guest]) expect(rows(peer).toSorted()).toEqual(['Draft', 'Page 1'])
  })
})
