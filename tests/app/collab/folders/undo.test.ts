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

/** Both peers list `expected`, and their canvases follow the panel's order. */
function expectRows(peers: EditorStore[], expected: string[]) {
  for (const peer of peers) {
    expect(rows(peer)).toEqual(expected)
    const pages = peer.getPageTree().filter((item) => item.kind === 'page')
    expect(peer.graph.getPages().map((page) => page.id)).toEqual(pages.map((page) => page.id))
  }
}

test('redoing a page deletion leaves a page when someone else deleted the others since', async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const first = host.graph.getPages()[0].id
    const second = host.graph.addPage('Second').id
    await settle()
    host.deletePage(second)
    host.undo.undo()
    await settle()
    guest.deletePage(first)
    await settle()

    host.undo.redo()
    await settle()
    expect(host.graph.getNode(second)).toBeUndefined()
    expectRows([host, guest], ['Page 1'])
    host.undo.undo()
    await settle()
    expect(guest.graph.getNode(second)?.name).toBe('Second')
  })
})

test('undoing a swap of two pages leaves the other where someone else moved it since', async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const a = host.graph.addPage('A').id
    const b = host.graph.addPage('B').id
    const from = host.createPageFolder('From', null, 0, [a, b])
    const to = host.createPageFolder('To', null, 1)
    await settle()
    host.movePageItem(b, from, 0)
    await settle()
    guest.movePageItem(a, to)
    await settle()

    host.undo.undo()
    await settle()
    expectRows([host, guest], ['From', 'From/B', 'To', 'To/A', 'Page 1'])
  })
})

test('redoing the first folder keeps the page order someone else chose since', async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const second = host.graph.addPage('Second').id
    await settle()
    host.createPageFolder('Work', null, 0)
    await settle()
    guest.movePageItem(second, null, 1)
    await settle()

    host.undo.undo()
    await settle()
    expectRows([host, guest], ['Second', 'Page 1'])
    host.undo.redo()
    await settle()
    expectRows([host, guest], ['Work', 'Second', 'Page 1'])
  })
})

test('canvases follow the panel after undo of a folder made before someone else made one', async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const b = host.graph.addPage('B').id
    const c = host.graph.addPage('C').id
    await settle()
    host.createPageFolder('Mine', null, 0, [c])
    await settle()
    guest.createPageFolder('Theirs', null, 0, [b])
    await settle()

    host.undo.undo()
    await settle()
    expectRows([host, guest], ['Theirs', 'Theirs/B', 'Page 1', 'C'])
  })
})

test('undoing a page move made before the first folder keeps canvases in the panel order', async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const first = host.graph.getPages()[0].id
    const second = host.graph.addPage('Second').id
    await settle()
    host.movePage(second, 0)
    await settle()
    guest.createPageFolder('Theirs', null, 0, [first])
    await settle()

    host.undo.undo()
    await settle()
    expectRows([host, guest], ['Second', 'Theirs', 'Theirs/Page 1'])
  })
})

test("redoing and undoing a page deletion brings back someone else's layers with the page", async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const page = host.graph.addPage('Draft').id
    await settle()
    host.deletePage(page)
    host.undo.undo()
    await settle()
    const layer = guest.graph.createNode('RECTANGLE', page, { name: 'Theirs' }).id
    await settle()

    host.undo.redo()
    await settle()
    for (const peer of [host, guest]) expect(peer.graph.getNode(layer)).toBeUndefined()
    host.undo.undo()
    await settle()
    for (const peer of [host, guest]) expect(peer.graph.getNode(layer)?.parentId).toBe(page)
  })
})

test('undoing a new page keeps it once someone else drew on it', async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const page = host.addPage('Shared')
    await settle()
    const layer = guest.graph.createNode('RECTANGLE', page, { name: 'Theirs' }).id
    await settle()

    for (const replay of [() => host.undo.undo(), () => host.undo.redo()]) {
      replay()
      await settle()
      expectRows([host, guest], ['Page 1', 'Shared'])
      for (const peer of [host, guest]) expect(peer.graph.getNode(layer)?.parentId).toBe(page)
    }
  })
})

test("redoing a page deletion keeps someone else's regrouping of its layers for undo", async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const page = host.graph.addPage('Draft').id
    const wrapped = host.graph.createNode('RECTANGLE', page, { name: 'Wrapped' }).id
    const moved = host.graph.createNode('RECTANGLE', page, { name: 'Moved' }).id
    await settle()
    host.deletePage(page)
    host.undo.undo()
    await settle()
    const first = guest.graph.getPages()[0].id
    const frame = guest.graph.createNode('FRAME', page, { name: 'Theirs' }).id
    guest.graph.reparentNode(wrapped, frame)
    guest.graph.reparentNode(moved, first)
    await settle()

    for (let round = 0; round < 2; round++) {
      host.undo.redo()
      await settle()
      for (const peer of [host, guest]) {
        expect(peer.graph.getNode(page)).toBeUndefined()
        expect(peer.graph.getNode(wrapped)).toBeUndefined()
        expect(peer.graph.getNode(moved)?.parentId).toBe(first)
      }
      host.undo.undo()
      await settle()
      for (const peer of [host, guest]) {
        expect(peer.graph.getNode(frame)?.parentId).toBe(page)
        expect(peer.graph.getNode(wrapped)?.parentId).toBe(frame)
        expect(peer.graph.getNode(moved)?.parentId).toBe(first)
      }
    }
  })
})

test('redoing a page deletion keeps a main component someone else has used since', async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const page = host.graph.addPage('Draft').id
    const main = host.graph.createNode('COMPONENT', page, { name: 'Button' }).id
    await settle()
    host.deletePage(page)
    host.undo.undo()
    await settle()
    guest.graph.createInstance(main, guest.graph.getPages()[0].id)
    await settle()

    host.undo.redo()
    await settle()
    for (const peer of [host, guest]) expect(peer.graph.getNode(main)?.deletedFrom).toEqual([page])
    host.undo.undo()
    await settle()
    for (const peer of [host, guest])
      expect(peer.graph.getNode(main)).toMatchObject({ parentId: page, deletedFrom: [] })
  })
})

test('undoing a new page others drew on leaves it where they moved it', async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const folder = host.createPageFolder('Work', null, 0)
    host.graph.addPage('Second')
    await settle()
    const page = host.addPage('Shared')
    await settle()
    guest.movePageItem(page, folder)
    guest.graph.createNode('RECTANGLE', page, { name: 'Theirs' })
    await settle()

    for (const replay of [() => host.undo.undo(), () => host.undo.redo()]) {
      replay()
      await settle()
      expectRows([host, guest], ['Work', 'Work/Shared', 'Page 1', 'Second'])
    }
  })
})

test('redoing a deletion someone else made since leaves the page for their undo', async () => {
  await withRoom(async ({ host, guest, settle }) => {
    const page = host.graph.addPage('Draft').id
    await settle()
    host.deletePage(page)
    host.undo.undo()
    await settle()
    const layer = guest.graph.createNode('RECTANGLE', page, { name: 'Theirs' }).id
    guest.deletePage(page)
    await settle()

    host.undo.redo()
    host.undo.undo()
    await settle()
    for (const peer of [host, guest]) expect(peer.graph.getNode(page)).toBeUndefined()
    guest.undo.undo()
    await settle()
    for (const peer of [host, guest]) expect(peer.graph.getNode(layer)?.parentId).toBe(page)
  })
})

test('redoing a new page others drew on keeps the order they gave it without folders', async () => {
  await withRoom(async ({ host, guest, settle }) => {
    host.graph.addPage('Second')
    await settle()
    const page = host.addPage('Shared')
    await settle()
    guest.movePage(page, 0)
    guest.graph.createNode('RECTANGLE', page, { name: 'Theirs' })
    await settle()

    for (const replay of [() => host.undo.undo(), () => host.undo.redo()]) {
      replay()
      await settle()
      expectRows([host, guest], ['Shared', 'Page 1', 'Second'])
    }
  })
})
