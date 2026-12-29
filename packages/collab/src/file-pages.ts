import type * as Y from 'yjs'

import type { SceneGraph } from '@open-pencil/scene-graph'
import { instanceMainComponent } from '@open-pencil/scene-graph/instances'
import { appendAll } from '@open-pencil/std/arrays'
import { createDeferred } from '@open-pencil/std/async'
import { sleep } from '@open-pencil/std/timing'

import { readPage, type YNodes } from './shared-tree/fields'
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

/** The room's map of the layers peers edited, each set to `true` once (`markEditedLayers`). */
export const EDITED_LAYERS_MAP = 'editedLayers'

/**
 * The layers peers changed in the room, as no load from a file does: their fields, their place,
 * their deletion, or their creation. A peer that holds one of them back for a page it has not
 * loaded from its file loads that page, since its save writes the page from the file otherwise;
 * layers another peer only loaded match the file, and their page stays unloaded. Entries are
 * never removed, and peers on an earlier build neither set nor read them.
 */
function editedLayers(ydoc: Y.Doc): Y.Map<boolean> {
  return ydoc.getMap<boolean>(EDITED_LAYERS_MAP)
}

/**
 * Records the layers a local edit changed that the room holds, those it deleted from the room,
 * and the children the room holds of a layer whose child list it wrote, whose order it changed.
 * A mark thus says the room held the layer, which a peer missing it reads as a deletion. Call
 * inside the edit's transaction, after its writes.
 */
export function markEditedLayers(
  ydoc: Y.Doc,
  graph: SceneGraph,
  ynodes: YNodes,
  edit: LocalEdit,
  deletedFromRoom: Iterable<string>
): void {
  const layers = editedLayers(ydoc)
  const mark = (id: string) => {
    if (!layers.has(id)) layers.set(id, true)
  }
  for (const key of ['changed', 'placed', 'reordered'] as const)
    for (const id of edit[key]) if (ynodes.has(id)) mark(id)
  for (const id of deletedFromRoom) mark(id)
  for (const id of edit.reordered)
    for (const childId of graph.getNode(id)?.childIds ?? []) if (ynodes.has(childId)) mark(childId)
}

export function isLayerEdited(ydoc: Y.Doc, id: string): boolean {
  return editedLayers(ydoc).has(id)
}

/**
 * Calls back with the layers the room newly records as edited, as a peer's edit or joining the
 * room brings them. Returns the unsubscribe.
 */
export function observeEditedLayers(ydoc: Y.Doc, handler: (ids: string[]) => void): () => void {
  const layers = editedLayers(ydoc)
  const observer = (event: Y.YMapEvent<boolean>) => {
    const added = [...event.changes.keys].filter(([, change]) => change.action === 'add')
    if (added.length > 0) handler(added.map(([id]) => id))
  }
  layers.observe(observer)
  return () => layers.unobserve(observer)
}

export interface HeldBackLayers {
  /**
   * Keeps a room layer out of the graph while the page that builds it has not loaded, and asks
   * for that page when a peer edited the layer: only the load lets the edit reach a save.
   */
  hold(id: string, pageId: string | undefined): void
  /**
   * Holds a layer and the room's layers under it, which leave the graph with it, each for its
   * room page, or the layer itself for `pageId`: a layer under a file layer that waits for its
   * page waits with it.
   */
  holdSubtree(graph: SceneGraph, ynodes: YNodes, id: string, pageId?: string): void
  /** Lets a layer go, asking for its page when a peer's edit, such as a deletion, did. */
  release(id: string, edited?: boolean): void
  /** Whether a layer is held. */
  has(id: string): boolean
  /** The page a held layer waits for. */
  pageOf(id: string): string | undefined
  /**
   * Asks the file which pending page builds a layer the room places on no pending page, or no
   * longer holds: a peer moved it off that page, or deleted it, before this peer saw it. A held
   * layer then waits for that page, and the page loads when a peer edited the layer, so the move
   * or the deletion reaches a save. The file is asked once per layer: which page holds a layer
   * in it never changes.
   */
  locate(id: string): void
  /**
   * Locates the layers a load left waiting for a page that has loaded without building them, as
   * a layer a peer moved from one page this peer has not loaded to another waits for the second:
   * the file says which page builds it. A layer nobody moved off its page is never one of them.
   */
  locateUnbuilt(isPagePending: (pageId: string | undefined) => boolean): void
  /**
   * Follows the layers a peer's edit newly records, as joining the room records every earlier
   * one: a file layer the room no longer holds was deleted, and its page loads, since a save
   * writes the page from the file otherwise. A held layer's deletion asks for its page itself.
   */
  followEdited(ids: Iterable<string>): void
  /**
   * Asks the editor to load a page, once until that load ends. Only the load puts the held layers
   * in the document, to show and save: a save writes a page this peer has not loaded from its
   * file. It is asked after the room's change applies, since a load records what it builds and a
   * peer's change does not. The page stays wanted until a request finds it loaded, so a load
   * that fails, or ends with the page still in the file, is tried again by `retry`.
   */
  request(pageId: string): void
  /** Asks again for the pages requested whose load has not put them in the document yet. */
  retry(): void
  /**
   * Waits until every page a peer's edit asked for is in the document. Rejects when one of them
   * cannot load, so a save does not write the file without that edit. Pages no peer edited stay
   * unloaded.
   */
  settle(): Promise<void>
  /**
   * Held layers that can join the graph now, parents before their children: those whose page
   * has loaded, and those whose parent a load just built or that join with them. A layer whose
   * page has not loaded waits even under a layer that is there, such as the page itself: the
   * file's copy of it may load yet, under the same ID.
   */
  takeReady(
    graph: SceneGraph,
    ynodes: YNodes,
    options: {
      /** Where the room's tree places a layer, as it resolves concurrent moves and deletions. */
      parentOf: (id: string) => string | null | undefined
      isPagePending: (pageId: string | undefined) => boolean
      built: ReadonlySet<string>
    }
  ): string[]
}

/** The file's answer to which pending page builds a layer, and whether it still counts. */
export interface FilePageAnswer {
  page: Promise<string | null>
  /** False once the room, or the document the question was asked of, has closed. */
  current: () => boolean
}

/** What held layers need of the room and of the editor's file. */
export interface HeldBackOptions {
  /** Starts loading a page from the file, or returns nothing when there is none to load. */
  loadPage: (pageId: string) => Promise<void> | undefined
  /** Asks the file which pending page builds a layer; nothing when it cannot answer. */
  askFile: (id: string) => FilePageAnswer | undefined
  /** Whether the file has yet to build a layer, which then waits for that load. */
  isUnbuilt: (id: string) => boolean
  /** Whether a peer edited a layer, as the room's `editedLayers` records. */
  isEdited: (id: string) => boolean
  /** Whether the room holds a layer. */
  inRoom: (id: string) => boolean
}

export function createHeldBackLayers({
  loadPage,
  askFile,
  isUnbuilt,
  isEdited,
  inRoom
}: HeldBackOptions): HeldBackLayers {
  /** Each held layer and the page it waits for. */
  const held = new Map<string, string | undefined>()
  const requested = new Set<string>()
  /** Pages requested and not found loaded yet, whose loads may have failed. */
  const wanted = new Set<string>()
  /** Pages asked for again while their load ran, which may end with the page still unloaded. */
  const askedAgain = new Set<string>()
  /** Layers whose page the file was asked for and has not answered yet. */
  const locating = new Set<string>()
  /** The file's answers, the page that builds each layer it was asked of, null for none. */
  const answers = new Map<string, string | null>()
  /** Page lookups and loads on their way. */
  const work = new Set<Promise<unknown>>()
  /** Edited layers a peer deleted while held here, which the file has yet to build. */
  const deleted = new Map<string, string | undefined>()

  /**
   * Ends a page's request with its load. A load that failed is not run again at once: the file
   * that failed it reads the same each time, and the room's next change retries it. One that
   * ended with the page unloaded, as a load another superseded does, runs once more when asked
   * for meanwhile; a page that loaded needs nothing.
   */
  async function settleRequest(pageId: string, load: Promise<void>) {
    try {
      await load
    } catch (error) {
      console.error('[Collab] Failed to load a page the room changed:', error)
      askedAgain.delete(pageId)
      return
    } finally {
      requested.delete(pageId)
    }
    if (askedAgain.delete(pageId)) request(pageId)
  }

  function request(pageId: string) {
    wanted.add(pageId)
    if (requested.has(pageId)) {
      askedAgain.add(pageId)
      return
    }
    requested.add(pageId)
    const done = createDeferred<null>()
    work.add(done.promise)
    const finish = () => {
      work.delete(done.promise)
      done.resolve(null)
    }
    queueMicrotask(() => {
      const load = loadPage(pageId)
      if (!load) {
        // Loaded, or nothing left to load it into: the edits that wanted it are in the document.
        requested.delete(pageId)
        wanted.delete(pageId)
        finish()
        return
      }
      void settleRequest(pageId, load).then(finish, finish)
    })
  }

  function hold(id: string, pageId: string | undefined) {
    held.set(id, pageId)
    if (pageId !== undefined && isEdited(id)) request(pageId)
  }

  /** Waits for the page the file builds a layer on, or loads it for a deleted edited layer. */
  function place(id: string, pageId: string | null) {
    // Its page may have loaded meanwhile, which settled the layer with the room.
    if (pageId === null || !isUnbuilt(id)) return
    if (held.has(id)) hold(id, pageId)
    else if (!inRoom(id) && isEdited(id)) request(pageId)
  }

  async function settleAnswer(id: string, answer: FilePageAnswer) {
    try {
      const pageId = await answer.page
      if (!answer.current()) return
      answers.set(id, pageId)
      place(id, pageId)
    } catch (error) {
      console.error('[Collab] Failed to find the page of a layer the room changed:', error)
    } finally {
      locating.delete(id)
    }
  }

  function locate(id: string) {
    const known = answers.get(id)
    if (known !== undefined) {
      place(id, known)
      return
    }
    if (locating.has(id)) return
    const answer = askFile(id)
    if (!answer) return
    locating.add(id)
    const finding = settleAnswer(id, answer)
    work.add(finding)
    void finding.then(() => work.delete(finding))
  }

  return {
    hold,
    holdSubtree(graph, ynodes, id, pageId) {
      const subtree = new Map<string, string | undefined>()
      const pending = [id]
      for (let current = pending.pop(); current !== undefined; current = pending.pop()) {
        const layer = ynodes.get(current)
        if (layer) subtree.set(current, readPage(layer))
        appendAll(pending, graph.getNode(current)?.childIds ?? [])
      }
      if (pageId !== undefined) subtree.set(id, pageId)
      graph.deleteNode(id)
      for (const [layerId, waitsFor] of subtree) hold(layerId, waitsFor)
    },
    release(id, edited = false) {
      const pageId = held.get(id)
      if (edited && pageId !== undefined) request(pageId)
      // The page it waited for may not be the one that builds it, which then loads after it.
      if (edited && held.has(id) && isUnbuilt(id)) deleted.set(id, pageId)
      held.delete(id)
    },
    has: (id) => held.has(id),
    pageOf: (id) => held.get(id),
    locate,
    followEdited(ids) {
      for (const id of ids) {
        if (inRoom(id) || held.has(id) || !isUnbuilt(id)) continue
        locate(id)
      }
    },
    request,
    retry() {
      for (const pageId of wanted) request(pageId)
    },
    async settle() {
      const attempted = new Set<string>()
      while (work.size > 0 || wanted.size > 0) {
        // A file load settles with the room in a later microtask than the page's load ends.
        await sleep(0)
        if (work.size > 0) {
          await Promise.all(work)
          continue
        }
        const remaining = [...wanted]
        if (remaining.some((pageId) => attempted.has(pageId))) {
          throw new Error('Could not load the pages with collaborators’ changes before saving.')
        }
        for (const pageId of remaining) {
          attempted.add(pageId)
          request(pageId)
        }
      }
    },
    locateUnbuilt(isPagePending) {
      for (const [id, pageId] of [...held, ...deleted]) {
        if (isPagePending(pageId)) continue
        if (isUnbuilt(id)) locate(id)
        else deleted.delete(id)
      }
    },
    takeReady(graph, ynodes, { parentOf, isPagePending, built }) {
      const ready = new Set<string>()
      for (let progressed = true; progressed;) {
        progressed = false
        for (const id of held.keys()) {
          const ynode = ynodes.get(id)
          if (!ynode) {
            held.delete(id)
            continue
          }
          const parent = parentOf(id)
          if (parent === undefined || parent === null || isUnbuilt(id)) continue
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
  /**
   * Instances the load built that the room lacks: the file built them from its own components,
   * which may differ from the room's, so they sync against the room's before they are sent.
   */
  newInstances: string[]
  /** What of the load the room does not hold yet, to send to it. */
  send: LocalEdit
  /** Pages whose layers the room holds once `send` reaches it. */
  sentPages: string[]
}

/** A settled load, and whether the room's layers it brought in are in an earlier rooms' shape. */
export interface SettledLoad extends FileLoadOutcome {
  legacy: boolean
}

/**
 * Splits a load between the room and this peer. A loaded layer the room holds takes the room's
 * copy, unless the room has it on another page, where a peer moved it: there it waits for that
 * page. One the room lacks on a page the room holds whole, or one a peer edited, was deleted by
 * its peers and is dropped. A layer the room holds says nothing of its children: a page's load brings in the
 * components it uses from other pages without their siblings, so the room may hold a frame and
 * not yet the rest of it. Anything else is new to the room and is sent, with the pages it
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
  const newInstances: string[] = []
  const underDropped = (id: string) =>
    graph.closest(id, (node) => dropped.has(node.id)) !== undefined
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
    // Lacking it, the room says a peer deleted it when its page is held whole, or when a peer
    // edited it: the room records an edit only of a layer it held, such as a component layer a
    // page using it brought in without the rest of its page.
    if ((page !== undefined && held.has(page)) || isLayerEdited(ydoc, id)) {
      dropped.add(id)
      continue
    }
    if (graph.getNode(id)?.type === 'INSTANCE') newInstances.push(id)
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
  return { fromRoom: [...fromRoom], dropped: [...dropped], newInstances, send, sentPages }
}

/**
 * The new instances of a load whose components the room changed: those whose component, or a
 * component nested in it, took one of `touched`. The rest match the file, as the load built them.
 */
export function loadedInstancesToSync(
  graph: SceneGraph,
  newInstances: readonly string[],
  touched: ReadonlySet<string>
): string[] {
  const components = new Set<string>()
  const pending = [...touched]
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    const component = graph.closest(id, (node) => node.type === 'COMPONENT')
    if (!component || components.has(component.id)) continue
    components.add(component.id)
    appendAll(pending, graph.instanceIndex.get(component.id) ?? [])
  }
  return newInstances.filter((id) => {
    const node = graph.getNode(id)
    const main = node ? instanceMainComponent(graph, node) : undefined
    return main !== undefined && components.has(main.id)
  })
}
