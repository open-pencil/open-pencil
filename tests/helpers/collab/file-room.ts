import type * as Y from 'yjs'

import { FigmaAPI } from '@open-pencil/core/figma-api'
import { exportFigFile, populateFigPage, readFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'
import { createMemoryRooms } from '@open-pencil/test-support/collab/memory-transport'

import { openRoomSession, type RoomSession } from '@/app/collab/session'
import { createEditorStore, type EditorStore } from '@/app/editor/session'

const ROOM = 'cccccccccccccccccccccccccccccccc'

/** A tab that opened the file and follows the room. */
export interface FileTab {
  store: EditorStore
  session: RoomSession
  /** The pages this tab loaded from its file after opening, by name. */
  loaded: string[]
  /** How many layers the room holds, as this tab's copy of it has them. */
  nodes: () => number
}

/** What a tab does to its editor before it joins the room. */
export type BeforeJoin = (store: EditorStore) => void

/**
 * Opens a `.fig` in tabs that share one room, as tabs of a Cloud document do: each opens its
 * first page, the first tab seeds the room with what it has loaded, and later tabs follow it.
 */
export async function withFileTabs(
  bytes: Uint8Array,
  run: (
    open: (beforeJoin?: BeforeJoin) => Promise<FileTab>,
    settle: () => Promise<void>
  ) => Promise<void>
): Promise<void> {
  const rooms = createMemoryRooms()
  const tabs: FileTab[] = []
  try {
    await run(async (beforeJoin) => {
      const graph = await readFigFile(new File([bytes.slice()], 'Kit.fig'), {
        populate: 'first-page'
      })
      const store = createEditorStore(graph)
      beforeJoin?.(store)
      const loaded: string[] = []
      store.onEditorEvent('page:loading', (pageId) => {
        loaded.push(store.graph.getNode(pageId)?.name ?? pageId)
      })
      let room: Y.Doc | undefined
      const session = openRoomSession({
        roomId: ROOM,
        store,
        origin: 'shared',
        holdsDocument: true,
        leavable: false,
        openSavedCopy: (_roomId, ydoc) => {
          room = ydoc
          return { whenSynced: Promise.resolve(), destroy: () => undefined }
        },
        joinRoom: rooms.join
      })
      const tab: FileTab = {
        store,
        session,
        loaded,
        nodes: () => expectDefined(room, 'room').getMap('nodes').size
      }
      tabs.push(tab)
      await rooms.settle()
      if (!session.roomHasDocument()) {
        session.shareDocument()
        await rooms.settle()
      }
      return tab
    }, rooms.settle)
  } finally {
    for (const { session, store } of tabs) {
      session.dispose()
      store.dispose()
    }
  }
}

/** The layers with this name. */
export function named(graph: SceneGraph, name: string): SceneNode[] {
  return [...graph.nodes.values()].filter((node) => node.name === name)
}

/** What a peer's save holds, every page loaded. */
export async function saved(peer: FileTab): Promise<SceneGraph> {
  const bytes = await exportFigFile(peer.store.graph)
  const graph = await readFigFile(new File([bytes.slice()], 'Saved.fig'), { populate: 'all' })
  for (const page of graph.getPages(true)) populateFigPage(graph, page.id)
  return graph
}

/** The kit with layers and a frame on the screens and two styles, for edits to them. */
export async function editsFile(): Promise<Uint8Array> {
  await initCodec()
  const graph = new SceneGraph()
  const [cover] = graph.getPages()
  graph.updateNode(cover.id, { name: 'Cover' })
  graph.createNode('RECTANGLE', cover.id, { name: 'Title' })
  const screens = graph.addPage('Screens')
  graph.createNode('RECTANGLE', screens.id, { name: 'Backdrop' })
  graph.createNode('RECTANGLE', screens.id, { name: 'Card' })
  const panel = graph.createNode('FRAME', screens.id, { name: 'Panel' })
  graph.createNode('RECTANGLE', panel.id, { name: 'Field' })
  const figma = new FigmaAPI(graph)
  figma.createPaintStyle().name = 'Brand'
  figma.createPaintStyle().name = 'Muted'
  return exportFigFile(graph)
}

export type Layout = Record<'cover' | 'screens' | 'internal', string[]>

/** Each page's layers by name, the internal page's styles included. */
export function layout(graph: SceneGraph): Layout {
  const page = (find: (page: SceneNode) => boolean) =>
    graph.getChildren(expectDefined(graph.getPages(true).find(find), 'page').id)
  const names = (layers: SceneNode[]) => layers.map((layer) => layer.name)
  return {
    cover: names(page((candidate) => candidate.name === 'Cover')),
    screens: names(page((candidate) => candidate.name === 'Screens')),
    internal: names(page((candidate) => candidate.internalOnly))
  }
}

export function layerNamed(peer: FileTab, name: string): SceneNode {
  return expectDefined(named(peer.store.graph, name)[0], name)
}

export function pageOf(peer: FileTab, name: string): string {
  return expectDefined(
    peer.store.graph.getPages(true).find((page) => page.name === name),
    name
  ).id
}

/** The screens' layers in a peer's saved file. */
export async function savedScreens(peer: FileTab): Promise<string[]> {
  return layout(await saved(peer)).screens
}

export const FILE_SCREENS = ['Backdrop', 'Card', 'Panel']
