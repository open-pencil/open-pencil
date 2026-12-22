import { describe, expect, test } from 'bun:test'

import * as Y from 'yjs'

import { exportFigFile, readFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { isLegacyInstanceLayer } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'
import { createMemoryRooms } from '@open-pencil/test-support/collab/memory-transport'

import { openRoomSession, type RoomSession } from '@/app/collab/session'
import { createEditorStore, type EditorStore } from '@/app/editor/session'

const ROOM = 'cccccccccccccccccccccccccccccccc'

/** A file whose later pages load when first shown: a cover, the components, and screens. */
async function threePageFile(): Promise<Uint8Array> {
  await initCodec()
  const graph = new SceneGraph()
  const [cover] = graph.getPages()
  graph.updateNode(cover.id, { name: 'Cover' })
  graph.createNode('RECTANGLE', cover.id, { name: 'Title' })
  const components = graph.addPage('Components')
  // The button sits in a frame beside a note no instance uses, which a page using the button
  // does not load.
  const shelf = graph.createNode('FRAME', components.id, { name: 'Shelf' })
  graph.createNode('RECTANGLE', shelf.id, { name: 'Note' })
  const button = graph.createNode('COMPONENT', shelf.id, { name: 'Button' })
  const frame = graph.createNode('FRAME', button.id, { name: 'Body' })
  graph.createNode('TEXT', frame.id, { name: 'Label', text: 'Label' })
  const screens = graph.addPage('Screens')
  graph.createInstance(button.id, screens.id, { name: 'Primary' })
  graph.createInstance(button.id, screens.id, { name: 'Secondary' })
  graph.createNode('RECTANGLE', screens.id, { name: 'Backdrop' })
  return exportFigFile(graph)
}

function layerCount(graph: SceneGraph): number {
  let count = 0
  const visit = (id: string) => {
    for (const child of graph.getChildren(id)) {
      count++
      visit(child.id)
    }
  }
  for (const page of graph.getPages()) visit(page.id)
  return count
}

function named(graph: SceneGraph, name: string): SceneNode[] {
  return [...graph.nodes.values()].filter((node) => node.name === name)
}

function pageNamed(store: EditorStore, name: string): string {
  return expectDefined(
    store.graph.getPages().find((page) => page.name === name),
    name
  ).id
}

/** A tab of the file in the room. */
interface Tab {
  store: EditorStore
  nodes: () => number
  session: RoomSession
  room: () => Y.Doc
}

/**
 * Opens the file in tabs that share one room, as tabs of a Cloud document do: the first seeds the
 * room with what it has loaded, the first page, and later tabs follow it. A tab opened with
 * `saved` reopens the room from that saved state.
 */
async function withTabs(
  run: (open: (saved?: Uint8Array) => Promise<Tab>, settle: () => Promise<void>) => Promise<void>
) {
  const bytes = await threePageFile()
  const rooms = createMemoryRooms()
  const sessions: RoomSession[] = []
  const stores: EditorStore[] = []
  try {
    await run(async (saved) => {
      const graph = await readFigFile(new File([bytes.slice()], 'Kit.fig'), {
        populate: 'first-page'
      })
      const store = createEditorStore(graph)
      let room: Y.Doc | undefined
      const session = openRoomSession({
        roomId: ROOM,
        store,
        origin: 'shared',
        holdsDocument: true,
        leavable: false,
        openSavedCopy: (_roomId, ydoc) => {
          room = ydoc
          if (saved) Y.applyUpdate(ydoc, saved)
          return { whenSynced: Promise.resolve(), destroy: () => undefined }
        },
        joinRoom: rooms.join
      })
      stores.push(store)
      sessions.push(session)
      await rooms.settle()
      if (!session.roomHasDocument()) {
        session.shareDocument()
        await rooms.settle()
      }
      const ydoc = () => expectDefined(room, 'room')
      return { store, session, nodes: () => ydoc().getMap('nodes').size, room: ydoc }
    }, rooms.settle)
  } finally {
    for (const session of sessions) session.dispose()
    for (const store of stores) store.dispose()
  }
}

async function loadPages(store: EditorStore, settle: () => Promise<void>, ...names: string[]) {
  for (const name of names) await store.loadPageNodes(pageNamed(store, name))
  await settle()
}

describe('pages a tab loads from its file in a room', () => {
  test('join the room once, however many tabs load them', async () => {
    await withTabs(async (open, settle) => {
      const first = await open()
      expect(first.store.isPagePending(pageNamed(first.store, 'Screens'))).toBe(true)
      await loadPages(first.store, settle, 'Components', 'Screens')
      const layers = layerCount(first.store.graph)
      const roomLayers = first.nodes()

      for (let reopen = 0; reopen < 2; reopen++) {
        const next = await open()
        await loadPages(next.store, settle, 'Components', 'Screens')
        expect(layerCount(next.store.graph)).toBe(layers)
        expect(next.nodes()).toBe(roomLayers)
        expect(named(next.store.graph, 'Label')).toHaveLength(3)
      }
      expect(layerCount(first.store.graph)).toBe(layers)
    })
  })

  test('keep a layer another tab deleted out of a tab that loads its page later', async () => {
    await withTabs(async (open, settle) => {
      const first = await open()
      await loadPages(first.store, settle, 'Components', 'Screens')
      const backdrop = expectDefined(named(first.store.graph, 'Backdrop')[0], 'backdrop')
      first.store.graph.deleteNode(backdrop.id)
      await settle()

      const next = await open()
      await loadPages(next.store, settle, 'Components', 'Screens')
      expect(named(next.store.graph, 'Backdrop')).toEqual([])
    })
  })

  test('show another tab’s change inside an instance to a tab that loads its page later', async () => {
    await withTabs(async (open, settle) => {
      const first = await open()
      await loadPages(first.store, settle, 'Components', 'Screens')
      const primary = expectDefined(named(first.store.graph, 'Primary')[0], 'instance')
      const label = expectDefined(
        named(first.store.graph, 'Label').find(
          (node) =>
            first.store.graph.closest(node.id, (layer) => layer.id === primary.id) !== undefined
        ),
        'label in the instance'
      )
      first.store.graph.updateNode(label.id, { text: 'Buy now' })
      await settle()

      const next = await open()
      await loadPages(next.store, settle, 'Components', 'Screens')
      expect(next.store.graph.getNode(label.id)?.text).toBe('Buy now')
      expect(named(next.store.graph, 'Label')).toHaveLength(3)
    })
  })

  test('leave the room with no unsaved edits, as the stored document holds them already', async () => {
    await withTabs(async (open, settle) => {
      const first = await open()
      first.session.saves.markSaved(first.session.saves.counts())
      await loadPages(first.store, settle, 'Components', 'Screens')
      expect(first.nodes()).toBeGreaterThan(0)
      expect(first.session.saves.unsaved()).toBe(false)
    })
  })

  test('keep the rest of a frame that another page’s load brought into the room', async () => {
    await withTabs(async (open, settle) => {
      const first = await open()
      await loadPages(first.store, settle, 'Screens')
      expect(first.store.isPagePending(pageNamed(first.store, 'Components'))).toBe(true)

      const next = await open()
      await loadPages(next.store, settle, 'Components', 'Screens')
      expect(named(next.store.graph, 'Note')).toHaveLength(1)
      expect(named(next.store.graph, 'Shelf')).toHaveLength(1)
    })
  })

  test('leave out copies of a layer another tab deleted from a component', async () => {
    await withTabs(async (open, settle) => {
      const first = await open()
      await loadPages(first.store, settle, 'Components')
      const body = expectDefined(named(first.store.graph, 'Body')[0], 'component body')
      first.store.graph.deleteNode(body.id)
      await settle()

      const next = await open()
      await loadPages(next.store, settle, 'Screens', 'Components')
      await settle()
      expect(named(next.store.graph, 'Body')).toEqual([])
      expect(named(next.store.graph, 'Label')).toEqual([])
      const third = await open()
      await loadPages(third.store, settle, 'Screens', 'Components')
      expect(named(third.store.graph, 'Body')).toEqual([])
    })
  })

  test('convert the earlier layers of a room that a page load brings in', async () => {
    await withTabs(async (open, settle) => {
      const first = await open()
      await loadPages(first.store, settle, 'Components', 'Screens')
      const primaryId = expectDefined(named(first.store.graph, 'Primary')[0], 'instance').id
      const next = await open()
      first.session.dispose()
      await settle()
      // A peer of an earlier build, which kept copies' overrides apart, writes the instance.
      const ynode = next.room().getMap<Y.Map<unknown>>('nodes').get(primaryId)
      expectDefined(ynode, 'room instance').set('instanceOverrides', {
        self: [],
        layers: [],
        descendants: []
      })
      await settle()

      expect(next.store.isPagePending(pageNamed(next.store, 'Screens'))).toBe(true)
      await loadPages(next.store, settle, 'Components', 'Screens')
      const primary = expectDefined(next.store.graph.getNode(primaryId), 'instance')
      expect(isLegacyInstanceLayer(next.store.graph, primary)).toBe(false)
      expect(ynode?.get('instanceOverrides')).not.toHaveProperty('descendants')
    })
  })
})
