import { describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { exportFigFile, populateFigPage, readFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { getSharedStyles, sharedStyleLayers } from '@open-pencil/scene-graph/shared-styles'
import { expectDefined } from '@open-pencil/test-support/assert'
import { createMemoryRooms } from '@open-pencil/test-support/collab/memory-transport'

import { openRoomSession, type RoomSession } from '@/app/collab/session'
import { createEditorStore, type EditorStore } from '@/app/editor/session'

const ROOM = 'dddddddddddddddddddddddddddddddd'

/**
 * A cover and a page of screens, the screens loading when first shown; with styles, the file
 * also has the internal page that holds them, which no one opens.
 */
async function kitFile({ styles }: { styles: boolean }): Promise<Uint8Array> {
  await initCodec()
  const graph = new SceneGraph()
  const [cover] = graph.getPages()
  graph.updateNode(cover.id, { name: 'Cover' })
  graph.createNode('RECTANGLE', cover.id, { name: 'Title' })
  const screens = graph.addPage('Screens')
  graph.createNode('RECTANGLE', screens.id, { name: 'Backdrop' })
  if (styles) new FigmaAPI(graph).createPaintStyle().name = 'Brand'
  return exportFigFile(graph)
}

type Peer = { store: EditorStore; session: RoomSession }

/** Opens the file in peers that share one room; the first shares what it has loaded. */
async function withPeers(
  bytes: Uint8Array,
  run: (open: () => Promise<Peer>, settle: () => Promise<void>) => Promise<void>
) {
  const rooms = createMemoryRooms()
  const peers: Peer[] = []
  try {
    await run(async () => {
      const graph = await readFigFile(new File([bytes.slice()], 'Kit.fig'), {
        populate: 'first-page'
      })
      const store = createEditorStore(graph)
      const session = openRoomSession({
        roomId: ROOM,
        store,
        origin: 'shared',
        holdsDocument: true,
        leavable: false,
        openSavedCopy: () => ({ whenSynced: Promise.resolve(), destroy: () => undefined }),
        joinRoom: rooms.join
      })
      peers.push({ store, session })
      await rooms.settle()
      if (!session.roomHasDocument()) {
        session.shareDocument()
        await rooms.settle()
      }
      return { store, session }
    }, rooms.settle)
  } finally {
    for (const { session, store } of peers) {
      session.dispose()
      store.dispose()
    }
  }
}

function named(graph: SceneGraph, name: string): SceneNode[] {
  return [...graph.nodes.values()].filter((node) => node.name === name)
}

function styleNames(graph: SceneGraph): string[] {
  return getSharedStyles(graph, 'fill').map((style) => style.name)
}

/** The name of the fill style a layer uses, or null when its reference does not resolve. */
function fillStyleOf(graph: SceneGraph, name: string): string | null {
  const layer = expectDefined(named(graph, name)[0], name)
  if (!layer.fillStyleId) return null
  return sharedStyleLayers(graph).get(layer.fillStyleId)?.name ?? null
}

/** What a peer's save holds, every page loaded. */
async function saved(peer: Peer): Promise<SceneGraph> {
  const bytes = await exportFigFile(peer.store.graph)
  const graph = await readFigFile(new File([bytes.slice()], 'Saved.fig'), { populate: 'all' })
  for (const page of graph.getPages(true)) populateFigPage(graph, page.id)
  return graph
}

/** Creates a fill style and fills the cover's title with it, as the styles panel does. */
async function styleTitle(peer: Peer) {
  const figma = new FigmaAPI(peer.store.graph)
  const style = figma.createPaintStyle()
  style.name = 'Accent'
  style.paints = [{ type: 'SOLID', color: { r: 1, g: 0, b: 0 }, opacity: 1 }]
  const title = expectDefined(named(peer.store.graph, 'Title')[0], 'title')
  await expectDefined(figma.getNodeById(title.id), 'title').setFillStyleIdAsync(style.id)
}

function internalPage(peer: Peer): string {
  return expectDefined(
    peer.store.graph.getPages(true).find((page) => page.internalOnly),
    'internal page'
  ).id
}

async function expectStyledTitle(peer: Peer) {
  expect(styleNames(peer.store.graph)).toEqual(['Accent', 'Brand'])
  expect(fillStyleOf(peer.store.graph, 'Title')).toBe('Accent')
  const file = await saved(peer)
  expect(styleNames(file)).toEqual(['Accent', 'Brand'])
  expect(fillStyleOf(file, 'Title')).toBe('Accent')
}

describe('layers the room brings for a page a peer has not loaded', () => {
  test('a style another peer creates is listed, used, and saved', async () => {
    await withPeers(await kitFile({ styles: true }), async (open, settle) => {
      const first = await open()
      const second = await open()
      expect(second.store.isPagePending(internalPage(second))).toBe(true)

      await styleTitle(first)
      await settle()

      await expectStyledTitle(second)
      await expectStyledTitle(first)
    })
  })

  test('a style created before a peer joins is listed, used, and saved', async () => {
    await withPeers(await kitFile({ styles: true }), async (open, settle) => {
      const first = await open()
      await styleTitle(first)
      await settle()

      const late = await open()
      await settle()
      await expectStyledTitle(late)
    })
  })

  test('a style in a file without styles arrives with the page that holds it', async () => {
    await withPeers(await kitFile({ styles: false }), async (open, settle) => {
      const first = await open()
      const second = await open()
      const figma = new FigmaAPI(first.store.graph)
      const style = figma.createPaintStyle()
      style.name = 'Accent'
      const title = expectDefined(named(first.store.graph, 'Title')[0], 'title')
      await expectDefined(figma.getNodeById(title.id), 'title').setFillStyleIdAsync(style.id)
      await settle()

      expect(styleNames(second.store.graph)).toEqual(['Accent'])
      expect(fillStyleOf(second.store.graph, 'Title')).toBe('Accent')
      const file = await saved(second)
      expect(styleNames(file)).toEqual(['Accent'])
      expect(fillStyleOf(file, 'Title')).toBe('Accent')
    })
  })

  test('edits on a page a peer never opens are in that peer’s save, once', async () => {
    await withPeers(await kitFile({ styles: false }), async (open, settle) => {
      const first = await open()
      const second = await open()
      const screens = expectDefined(
        first.store.graph.getPages().find((page) => page.name === 'Screens'),
        'screens'
      ).id
      await first.store.loadPageNodes(screens)
      await settle()
      first.store.graph.createNode('RECTANGLE', screens, { name: 'Added' })
      const backdrop = expectDefined(named(first.store.graph, 'Backdrop')[0], 'backdrop')
      first.store.graph.updateNode(backdrop.id, { name: 'Renamed' })
      await settle()

      expect(second.store.graph.getChildren(screens).map((layer) => layer.name)).toEqual([
        'Renamed',
        'Added'
      ])
      const file = await saved(second)
      const page = expectDefined(
        file.getPages().find((candidate) => candidate.name === 'Screens'),
        'saved screens'
      )
      expect(file.getChildren(page.id).map((layer) => layer.name)).toEqual(['Renamed', 'Added'])
    })
  })
})

/** The kit with two layers on the screens and two styles, for edits to layers the file has. */
async function editsFile(): Promise<Uint8Array> {
  await initCodec()
  const graph = new SceneGraph()
  const [cover] = graph.getPages()
  graph.updateNode(cover.id, { name: 'Cover' })
  graph.createNode('RECTANGLE', cover.id, { name: 'Title' })
  const screens = graph.addPage('Screens')
  graph.createNode('RECTANGLE', screens.id, { name: 'Backdrop' })
  graph.createNode('RECTANGLE', screens.id, { name: 'Card' })
  const figma = new FigmaAPI(graph)
  figma.createPaintStyle().name = 'Brand'
  figma.createPaintStyle().name = 'Muted'
  return exportFigFile(graph)
}

const RED = { r: 1, g: 0, b: 0, a: 1 }

type Layout = Record<'cover' | 'screens' | 'internal', string[]>

/** Each page's layers by name, the internal page's styles included. */
function layout(graph: SceneGraph): Layout {
  const page = (find: (page: SceneNode) => boolean) =>
    graph.getChildren(expectDefined(graph.getPages(true).find(find), 'page').id)
  const names = (layers: SceneNode[]) => layers.map((layer) => layer.name)
  return {
    cover: names(page((candidate) => candidate.name === 'Cover')),
    screens: names(page((candidate) => candidate.name === 'Screens')),
    internal: names(page((candidate) => candidate.internalOnly))
  }
}

function layerNamed(peer: Peer, name: string): SceneNode {
  return expectDefined(named(peer.store.graph, name)[0], name)
}

function pageOf(peer: Peer, name: string): string {
  return expectDefined(
    peer.store.graph.getPages(true).find((page) => page.name === name),
    name
  ).id
}

/**
 * The first peer edits layers the file already has; the second never opens the page they are
 * on, then saves. The second peer's save writes what the first peer's would.
 */
async function expectEditSaved({
  edit,
  saved: inSave,
  shown = inSave,
  loadScreens = true,
  red
}: {
  edit: (first: Peer) => void
  /** Each page's layers in both saves. */
  saved?: Partial<Layout>
  /** Each page's layers in the second peer's document. */
  shown?: Partial<Layout>
  /** Whether the first peer loads the screens before its edit. */
  loadScreens?: boolean
  /** A layer both saves fill red. */
  red?: string
}) {
  await withPeers(await editsFile(), async (open, settle) => {
    const first = await open()
    const second = await open()
    if (loadScreens) await first.store.loadPageNodes(pageOf(first, 'Screens'))
    await settle()
    edit(first)
    await settle()

    if (shown) expect(layout(second.store.graph)).toMatchObject(shown)
    const [file, reference] = [await saved(second), await saved(first)]
    expect(layout(file)).toEqual(layout(reference))
    if (inSave) expect(layout(file)).toMatchObject(inSave)
    if (red) expect(named(file, red)[0]?.fills[0]?.color).toEqual(RED)
  })
}

const REDS = [
  { type: 'SOLID', color: RED, opacity: 1, visible: true, blendMode: 'NORMAL' }
] as const

describe('edits to a file’s layers on a page a peer never opens reach that peer’s save', () => {
  test('a layer renamed and filled', async () => {
    await expectEditSaved({
      edit: (first) =>
        first.store.graph.updateNode(layerNamed(first, 'Backdrop').id, {
          name: 'Renamed',
          fills: [...REDS]
        }),
      saved: { screens: ['Renamed', 'Card'] },
      red: 'Renamed'
    })
  })

  test('a layer deleted', async () => {
    await expectEditSaved({
      edit: (first) => first.store.graph.deleteNode(layerNamed(first, 'Card').id),
      saved: { screens: ['Backdrop'] }
    })
  })

  test('a layer reordered on its page', async () => {
    await expectEditSaved({
      edit: (first) =>
        first.store.graph.insertChildAt(layerNamed(first, 'Card').id, pageOf(first, 'Screens'), 0),
      saved: { screens: ['Card', 'Backdrop'] }
    })
  })

  test('a layer moved onto the page from a loaded one', async () => {
    await expectEditSaved({
      edit: (first) =>
        first.store.graph.reparentNode(layerNamed(first, 'Title').id, pageOf(first, 'Screens')),
      saved: { cover: [], screens: ['Backdrop', 'Card', 'Title'] }
    })
  })

  test('a layer moved onto the page by a peer that has not loaded it either', async () => {
    // Neither peer has the page's own layers, which load later, so the moved layer goes first.
    await expectEditSaved({
      edit: (first) =>
        first.store.graph.reparentNode(layerNamed(first, 'Title').id, pageOf(first, 'Screens')),
      saved: { cover: [], screens: ['Title', 'Backdrop', 'Card'] },
      shown: { cover: [], screens: ['Title'] },
      loadScreens: false
    })
  })

  test('a layer moved off the page to a loaded one', async () => {
    await expectEditSaved({
      edit: (first) =>
        first.store.graph.reparentNode(layerNamed(first, 'Backdrop').id, pageOf(first, 'Cover')),
      saved: { cover: ['Title', 'Backdrop'], screens: ['Card'] }
    })
  })

  test('a style renamed and filled', async () => {
    await expectEditSaved({
      edit: (first) =>
        first.store.graph.updateNode(layerNamed(first, 'Brand').id, {
          name: 'Primary',
          fills: [...REDS]
        }),
      saved: { internal: ['Primary', 'Muted'] },
      red: 'Primary'
    })
  })

  test('a style deleted', async () => {
    await expectEditSaved({
      edit: (first) => first.store.graph.deleteNode(layerNamed(first, 'Muted').id),
      saved: { internal: ['Brand'] }
    })
  })

  test('styles reordered', async () => {
    // Saves keep styles where the file had them, which the order of the internal page leaves be.
    await expectEditSaved({
      edit: (first) => {
        const internal = expectDefined(
          first.store.graph.getPages(true).find((page) => page.internalOnly),
          'internal page'
        )
        first.store.graph.insertChildAt(layerNamed(first, 'Muted').id, internal.id, 0)
      },
      shown: { internal: ['Muted', 'Brand'] }
    })
  })
})
