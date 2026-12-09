import type * as Y from 'yjs'

import type { SceneGraph } from '@open-pencil/scene-graph'

import { readPage, readParentEntries, type YNodes } from './shared-tree/fields'
import { createLocalEdit, isLocalEditEmpty, pageOf, type LocalEdit } from './shared-tree/sync'

/**
 * Layers an editor loaded from its file while it follows a room, as a page opened from a large
 * file loads when it is first shown. The room may hold them already, from another peer that
 * loaded the page earlier: the file names every layer alike each time it opens, so the room's
 * copy and this load's share their IDs, and the room's, which carries its peers' edits, wins.
 */
export interface FileLoad {
  /** What the load changed, as a local edit records it. */
  edit: LocalEdit
  /** Layers the load created, in the order it created them. */
  created: Set<string>
  /** Pages whose load from the file ended. */
  pages: Set<string>
}

export function createFileLoad(): FileLoad {
  return { edit: createLocalEdit(), created: new Set(), pages: new Set() }
}

export function isFileLoadEmpty(load: FileLoad): boolean {
  return load.created.size === 0 && load.pages.size === 0 && isLocalEditEmpty(load.edit)
}

/** Pages whose layers a room holds: each peer that sent a page's layers marks the page here. */
function roomPages(ydoc: Y.Doc): Y.Map<boolean> {
  return ydoc.getMap<boolean>('pages')
}

/** Records that the room holds the layers of these pages. Call inside a transaction. */
export function markRoomPages(ydoc: Y.Doc, pageIds: Iterable<string>): void {
  const pages = roomPages(ydoc)
  for (const id of pageIds) if (!pages.has(id)) pages.set(id, true)
}

/**
 * The pages whose layers the room holds, as the peers that sent them marked them. A page with
 * some layers in the room is not one of them: a page's load also brings in the components it
 * uses from other pages, and sharing a document sends those with it.
 */
function markedPages(ydoc: Y.Doc): Set<string> {
  return new Set(roomPages(ydoc).keys())
}

/** The parent a room layer was last placed under, by its highest counter. */
function roomParent(ynode: Y.Map<unknown>): string | undefined {
  let parent: string | undefined
  let highest = -Infinity
  for (const [parentId, counter] of readParentEntries(ynode) ?? []) {
    if (counter > highest) {
      highest = counter
      parent = parentId
    }
  }
  return parent
}

export interface HeldBackLayers {
  /** Keeps a room layer out of the graph while its page has not loaded from the file. */
  hold(id: string): void
  release(id: string): void
  /**
   * Held layers that can join the graph now, parents before their children: those whose page
   * has loaded, and those whose parent a load just built or that join with them. A layer whose
   * page has not loaded waits even under a layer that is there, such as the page itself: the
   * file's copy of it may load yet, under the same ID.
   */
  takeReady(
    graph: SceneGraph,
    ynodes: YNodes,
    options: { isPagePending: (pageId: string | undefined) => boolean; built: ReadonlySet<string> }
  ): string[]
}

export function createHeldBackLayers(): HeldBackLayers {
  const held = new Set<string>()
  return {
    hold: (id) => void held.add(id),
    release: (id) => void held.delete(id),
    takeReady(graph, ynodes, { isPagePending, built }) {
      const ready = new Set<string>()
      for (let progressed = true; progressed;) {
        progressed = false
        for (const id of held) {
          const ynode = ynodes.get(id)
          if (!ynode) {
            held.delete(id)
            continue
          }
          const parent = roomParent(ynode)
          if (parent === undefined) continue
          const placeable = isPagePending(readPage(ynode))
            ? built.has(parent) || ready.has(parent)
            : ready.has(parent) || graph.getNode(parent) !== undefined
          if (!placeable) continue
          held.delete(id)
          ready.add(id)
          progressed = true
        }
      }
      return [...ready]
    }
  }
}

export interface FileLoadOutcome {
  /** Loaded layers the room holds, which take the room's fields and place. */
  fromRoom: string[]
  /** Loaded layers that give way to the room's copy, or that the room's peers deleted. */
  dropped: string[]
  /** What of the load the room does not hold yet, to send to it. */
  send: LocalEdit
  /** Pages whose layers the room holds once `send` reaches it. */
  sentPages: string[]
}

/**
 * Splits a load between the room and this peer. A loaded layer the room holds takes the room's
 * copy, unless the room has it on another page, where a peer moved it: there it waits for that
 * page. One the room lacks under a layer or page the room holds was deleted by its peers and is
 * dropped, except a copy inside an instance, which no peer deletes: a room filled before copies
 * were named alike on every open holds its own copy under another ID, and the reader builds
 * later loads into this one. Anything else is new to the room and is sent, with the pages it
 * completes.
 */
export function settleFileLoad(
  graph: SceneGraph,
  ydoc: Y.Doc,
  ynodes: YNodes,
  load: FileLoad
): FileLoadOutcome {
  const held = markedPages(ydoc)
  const fromRoom = new Set<string>()
  const dropped = new Set<string>()
  const send = createLocalEdit()
  const underDropped = (id: string) =>
    graph.closest(id, (node) => dropped.has(node.id)) !== undefined
  const parentOf = (id: string) => graph.getNode(id)?.parentId ?? undefined
  const underRoomLayer = (id: string) => {
    const parentId = parentOf(id)
    return parentId ? graph.closest(parentId, (node) => fromRoom.has(node.id)) !== undefined : false
  }
  const insideInstance = (id: string) => {
    const parentId = parentOf(id)
    return parentId
      ? graph.closest(parentId, (node) => node.type === 'INSTANCE') !== undefined
      : false
  }
  for (const id of load.created) {
    if (!graph.getNode(id) || underDropped(id)) continue
    const ynode = ynodes.get(id)
    const page = pageOf(graph, id)
    if (ynode) {
      const roomPage = readPage(ynode)
      if (roomPage !== undefined && page !== undefined && roomPage !== page) dropped.add(id)
      else fromRoom.add(id)
      continue
    }
    const deleted = underRoomLayer(id) || (page !== undefined && held.has(page))
    if (deleted && !insideInstance(id)) {
      dropped.add(id)
      continue
    }
    send.changed.add(id)
    send.placed.add(id)
  }
  // What the load changed of layers it did not create is the room's to say where it holds them.
  const keepsRoom = (id: string) => {
    const page = pageOf(graph, id) ?? (graph.getNode(id)?.type === 'CANVAS' ? id : undefined)
    return ynodes.has(id) && page !== undefined && held.has(page)
  }
  for (const key of ['changed', 'placed', 'reordered'] as const) {
    for (const id of load.edit[key]) {
      if (load.created.has(id) || keepsRoom(id) || !graph.getNode(id)) continue
      send[key].add(id)
    }
  }
  // A load deletes only what it rolls back of itself, which the room never had.
  for (const id of load.edit.previousParents) send.previousParents.add(id)
  const sentPages = [...load.pages].filter((page) => !held.has(page))
  return { fromRoom: [...fromRoom], dropped: [...dropped], send, sentPages }
}
