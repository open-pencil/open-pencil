import { isEmptyObject, isEqual, omit, pickBy } from 'es-toolkit'
import * as Y from 'yjs'

import type { SceneGraph } from '@open-pencil/scene-graph'
import { instanceMainComponent } from '@open-pencil/scene-graph/instances'
import { siblingOrderKeys } from '@open-pencil/scene-graph/order-keys'
import { layerImageHashes } from '@open-pencil/scene-graph/transfer'
import { appendAll } from '@open-pencil/std/arrays'

import type { CollabEditor } from './editor'
import {
  createFileLoad,
  createHeldBackLayers,
  isFileLoadEmpty,
  markRoomPages,
  settleFileLoad,
  type FileLoad,
  type FileLoadOutcome
} from './file-pages'
import { hasLegacyInstanceLayers, migrateRoomInstanceLayers } from './instance-layers'
import { decodeNodeFromYjs, DOCUMENT_NODE_FIELDS, syncEncodedNodeToYMap } from './node/codec'
import { FILE_LOAD_ORIGIN } from './saves'
import {
  claimRoot,
  markTreeFormat,
  readOrderKey,
  readPage,
  readParentEntries,
  readRoot,
  writeOrderKey,
  writePage,
  writeParentEntry,
  writeRootEntries,
  type YNodes
} from './shared-tree/fields'
import {
  applySharedTree,
  createLocalEdit,
  createSharedTree,
  isLocalEditEmpty,
  keepSharedLayers,
  mergeLocalEdit,
  pageOf,
  recordLocalLayers,
  writeLocalPlacement,
  type LocalEdit,
  type SharedTree
} from './shared-tree/sync'

type YImages = Y.Map<Uint8Array>

type GraphBindingOptions = {
  editor: CollabEditor
  getYdoc: () => Y.Doc | null
  getYnodes: () => YNodes | null
  getSuppressGraphSync: () => boolean
  syncLocalEdit: (edit: LocalEdit) => void
  /**
   * Settles what a load from the editor's file added with the room, once the load ends. Without
   * it, a load reaches the room as any edit does.
   */
  syncFileLoad?: (load: FileLoad) => void
}

type YjsObserverOptions = {
  editor: CollabEditor
  ynodes: YNodes
  yimages: YImages
  /** Whether the room names an image by reference, which keeps it when its bytes leave. */
  hasImageRef?: (name: string) => boolean
  getSuppressYjsEvents: () => boolean
  setSuppressGraphSync: (value: boolean) => void
  /** Returns whether the changes brought layers in the shape older rooms shared. */
  applyYjsToGraph: (events: Y.YEvent<Y.Map<unknown>>[]) => boolean
}

type YjsGraphSyncOptions = {
  getEditor: () => CollabEditor
  getYdoc: () => Y.Doc | null
  getYnodes: () => YNodes | null
  getYimages: () => YImages | null
  /** Takes an image a layer uses to share some other way; false writes its bytes into the room. */
  shareImage?: (name: string, bytes: Uint8Array) => boolean
  setSuppressYjsEvents: (value: boolean) => void
  /**
   * Called after the room's layers reach the graph, which may have removed some, such as the page
   * the editor shows.
   */
  onApplied?: () => void
}

function logCollabSyncError(context: string, error: unknown) {
  console.error(`[Collab] ${context}:`, error)
}

/**
 * Collects the graph events of one edit and syncs them once, after the edit, in one Yjs
 * transaction, so a move writes its parent entry and order key against the final layer order.
 */
export function bindCollabGraphEvents({
  editor,
  getYdoc,
  getYnodes,
  getSuppressGraphSync,
  syncLocalEdit,
  syncFileLoad
}: GraphBindingOptions) {
  let edit = createLocalEdit()
  let load = createFileLoad()
  /** Page loads in progress; one may arrive in several batches, settled once it ends. */
  let loading = 0
  let bound = true

  function record(update: (pending: LocalEdit) => void, createdId?: string) {
    if (getSuppressGraphSync() || !getYdoc() || !getYnodes()) return
    // Layers loaded from the file are settled with the room even on a read-only document, whose
    // room may hold them already.
    if (editor.graph.isApplyingImportedState) {
      if (isFileLoadEmpty(load) && loading === 0) queueMicrotask(flushLoad)
      update(load.edit)
      if (createdId !== undefined) load.created.add(createdId)
      return
    }
    // A read-only document makes no edits of its own; what changes it is the room's.
    if (editor.isReadOnly()) return
    if (isLocalEditEmpty(edit)) queueMicrotask(flush)
    update(edit)
  }

  function flush() {
    const pending = edit
    edit = createLocalEdit()
    if (bound && getYdoc() && getYnodes()) syncLocalEdit(pending)
  }

  function flushLoad() {
    if (loading > 0) return
    const pending = load
    load = createFileLoad()
    if (!bound || !getYdoc() || !getYnodes() || isFileLoadEmpty(pending)) return
    if (syncFileLoad) syncFileLoad(pending)
    else if (!editor.isReadOnly()) syncLocalEdit(pending.edit)
  }

  const unbinds = [
    editor.onEditorEvent('node:updated', (id, changes) =>
      record((pending) => {
        // A direct parentId write, as a checkpoint restore makes, syncs as a move when it
        // differs from the shared tree; a childIds write re-keys the children out of order.
        pending.changed.add(id)
        if ('childIds' in changes) pending.reordered.add(id)
      })
    ),
    editor.onEditorEvent('node:created', (node) =>
      record((pending) => {
        pending.changed.add(node.id)
        pending.placed.add(node.id)
      }, node.id)
    ),
    editor.onEditorEvent('node:reparented', (nodeId, oldParentId) =>
      record((pending) => {
        pending.changed.add(nodeId)
        pending.placed.add(nodeId)
        if (oldParentId) pending.previousParents.add(oldParentId)
      })
    ),
    editor.onEditorEvent('node:reordered', (nodeId, _parentId, _index, previousParentId) =>
      record((pending) => {
        pending.placed.add(nodeId)
        if (previousParentId) pending.previousParents.add(previousParentId)
      })
    ),
    editor.onEditorEvent('node:deleted', (id) => record((pending) => pending.deleted.add(id))),
    editor.onEditorEvent('page:loading', () => {
      loading++
    }),
    editor.onEditorEvent('page:loaded', (pageId) => {
      loading = Math.max(0, loading - 1)
      // A load that was cancelled or rolled back leaves the page in the file, and the room must
      // not take it for one whose layers it holds.
      if (editor.isPagePending?.(pageId) !== true) load.pages.add(pageId)
      if (loading === 0) queueMicrotask(flushLoad)
    })
  ]
  return () => {
    // An edit made just before leaving still reaches the room.
    if (!isLocalEditEmpty(edit)) flush()
    // A page still loading is the file's to finish: the part that arrived would tell the room
    // its layers end there.
    if (loading === 0 && !isFileLoadEmpty(load)) flushLoad()
    loading = 0
    bound = false
    for (const unbind of unbinds) unbind()
  }
}

export function registerYjsObservers({
  editor,
  ynodes,
  yimages,
  hasImageRef,
  getSuppressYjsEvents,
  setSuppressGraphSync,
  applyYjsToGraph
}: YjsObserverOptions): () => void {
  function onNodes(events: Y.YEvent<Y.Map<unknown>>[]) {
    if (getSuppressYjsEvents()) return
    setSuppressGraphSync(true)
    let legacy = false
    try {
      // A collaborator's change is never an edit in progress here, such as an agent's, and it
      // carries what its edit derived, such as the layers instances gained from a component.
      legacy = editor.graph.applyPeerChangesDuring(() => applyYjsToGraph(events))
      editor.requestRender()
    } catch (error) {
      logCollabSyncError('Failed to apply remote graph changes', error)
    } finally {
      setSuppressGraphSync(false)
    }
    if (!legacy) return
    // Converting them is this peer's edit, which reaches the room.
    try {
      migrateRoomInstanceLayers(editor.graph)
    } catch (error) {
      logCollabSyncError('Failed to convert layers an older room shared', error)
    }
  }

  function onImages(event: Y.YMapEvent<Uint8Array>) {
    if (getSuppressYjsEvents()) return
    try {
      for (const [key, change] of event.changes.keys) {
        if (change.action === 'add' || change.action === 'update') {
          const data = yimages.get(key)
          if (data) editor.graph.images.set(key, new Uint8Array(data))
        } else if (!hasImageRef?.(key)) {
          editor.graph.images.delete(key)
        }
      }
      editor.requestRender()
    } catch (error) {
      logCollabSyncError('Failed to apply remote image changes', error)
    }
  }

  ynodes.observeDeep(onNodes)
  yimages.observe(onImages)
  return () => {
    ynodes.unobserveDeep(onNodes)
    yimages.unobserve(onImages)
  }
}

export function createYjsGraphSync({
  getEditor,
  getYdoc,
  getYnodes,
  getYimages,
  shareImage,
  setSuppressYjsEvents,
  onApplied
}: YjsGraphSyncOptions) {
  let shared: SharedTree | null = null
  /** Edits made before this peer knew the room's root, which the room did not take. */
  let heldBack = createLocalEdit()
  /** The room's layers on pages this peer has not loaded from its file yet. */
  const waiting = createHeldBackLayers()
  const isPagePending = (pageId: string | undefined) =>
    pageId !== undefined && getEditor().isPagePending?.(pageId) === true

  function sharedTreeOf(ydoc: Y.Doc): SharedTree {
    if (shared?.ydoc !== ydoc) {
      shared = createSharedTree(ydoc, () => getEditor().graph, getYnodes)
    }
    return shared
  }

  function writeNode(graph: SceneGraph, ynodes: YNodes, nodeId: string): void {
    const node = graph.getNode(nodeId)
    if (!node) return
    let ynode = ynodes.get(nodeId)
    if (!ynode) {
      ynode = new Y.Map()
      ynodes.set(nodeId, ynode)
    }
    syncEncodedNodeToYMap(node, ynode, nodeId === graph.rootId ? DOCUMENT_NODE_FIELDS : [])

    const localYimages = getYimages()
    if (!localYimages) return
    for (const imageHash of layerImageHashes(node)) {
      if (localYimages.has(imageHash)) {
        continue
      }
      const data = graph.images.get(imageHash)
      if (data && !shareImage?.(imageHash, data)) {
        localYimages.set(imageHash, data)
      }
    }
  }

  /** Writes one local edit: changed layers' fields, deletions, and where layers now sit. */
  function syncLocalEdit(edit: LocalEdit) {
    const graph = getEditor().graph
    const ydoc = getYdoc()
    const ynodes = getYnodes()
    if (!ydoc || !ynodes) return
    const tree = sharedTreeOf(ydoc)
    if (tree.rootId === null) mergeLocalEdit(heldBack, edit)
    setSuppressYjsEvents(true)
    try {
      ydoc.transact(() => {
        for (const id of edit.deleted) {
          if (graph.getNode(id)) {
            // Deleted and restored within the edit, as an undo can.
            edit.changed.add(id)
            edit.placed.add(id)
            continue
          }
          ynodes.delete(id)
          tree.tree.deleteLayer(id)
        }
        keepSharedLayers(tree, graph, edit)
        for (const id of edit.changed) writeNode(graph, ynodes, id)
        for (const id of edit.placed) if (!ynodes.has(id)) writeNode(graph, ynodes, id)
        writeLocalPlacement(tree, graph, ynodes, ydoc.getMap('meta'), edit)
      })
    } catch (error) {
      logCollabSyncError('Failed to sync local edit', error)
    } finally {
      setSuppressYjsEvents(false)
    }
  }

  function syncNodeToYjs(nodeId: string) {
    const edit = createLocalEdit()
    edit.changed.add(nodeId)
    syncLocalEdit(edit)
  }

  /**
   * Shares this peer's whole document, as Share does: every layer, its parent with counter 0, its
   * order, and its page, with its root as the room's.
   */
  function syncAllNodesToYjs() {
    const graph = getEditor().graph
    const ydoc = getYdoc()
    const ynodes = getYnodes()
    if (!ydoc || !ynodes) return
    setSuppressYjsEvents(true)
    try {
      ydoc.transact(() => {
        for (const node of graph.getAllNodes()) writeNode(graph, ynodes, node.id)
        markRoomPages(
          ydoc,
          graph
            .getPages(true)
            .map((page) => page.id)
            .filter((id) => !isPagePending(id))
        )
        for (const node of graph.getAllNodes()) {
          const ynode = ynodes.get(node.id)
          if (!ynode) continue
          if (node.parentId === null) writeRootEntries(ynode)
          const pageId = pageOf(graph, node.id)
          if (pageId !== undefined) writePage(ynode, pageId)
          const children = node.childIds.filter((id) => graph.getNode(id)?.parentId === node.id)
          const keys = siblingOrderKeys(children.map(() => undefined))
          children.forEach((childId, index) => {
            const child = ynodes.get(childId)
            if (!child) return
            writeParentEntry(child, node.id, 0)
            writeOrderKey(child, keys[index])
          })
        }
        claimRoot(ydoc.getMap('meta'), graph.rootId)
        markTreeFormat(ydoc.getMap('meta'))
      })
      heldBack = createLocalEdit()
      recordLocalLayers(sharedTreeOf(ydoc), ynodes, ydoc.getMap('meta'), ynodes.keys())
    } catch (error) {
      logCollabSyncError('Failed to sync document', error)
    } finally {
      setSuppressYjsEvents(false)
    }
  }

  /** Applies the room's changes; true when they brought layers in an older room's shape. */
  function applyYjsToGraph(events: Y.YEvent<Y.Map<unknown>>[]): boolean {
    const editor = getEditor()
    const ydoc = getYdoc()
    const ynodes = getYnodes()
    if (!ydoc || !ynodes) return false
    const changed = new Set<string>()
    const deleted = new Set<string>()
    for (const event of events) {
      if (event.target === ynodes) {
        for (const [key, change] of event.changes.keys) {
          if (change.action === 'delete') deleted.add(key)
          else changed.add(key)
        }
        continue
      }
      // The path from the nodes map starts with the layer's id, for its fields or its parents map.
      const [nodeId] = event.path
      if (typeof nodeId === 'string') changed.add(nodeId)
    }

    const roomRoot = readRoot(ydoc.getMap('meta'))
    for (const nodeId of changed) {
      const ynode = ynodes.get(nodeId)
      if (ynode) applyYnodeToGraph(editor.graph, nodeId, ynode, roomRoot)
    }
    const gone = [...deleted].filter((nodeId) => !ynodes.has(nodeId))
    for (const nodeId of gone) waiting.release(nodeId)
    // Moves go first, so a layer moved out of a deleted parent survives the deletion.
    applySharedTree(sharedTreeOf(ydoc), editor.graph, ynodes, ydoc.getMap('meta'), changed, gone)
    for (const nodeId of gone) editor.graph.deleteNode(nodeId)
    onApplied?.()
    return hasLegacyInstanceLayers(editor.graph, changed)
  }

  /**
   * Applies a layer's own fields; `applySharedTree` places it in the tree afterwards. A new layer
   * on a page not loaded from its file yet waits for it, so the file's copy is never built beside
   * it; the room's tree still places it where concurrent moves and deletions leave it.
   */
  function applyYnodeToGraph(
    graph: SceneGraph,
    nodeId: string,
    ynode: Y.Map<unknown>,
    roomRoot: string | undefined,
    wait = true
  ): boolean {
    const decoded = decodeNodeFromYjs(ynode)
    // The document node's plugin data arrives entry by entry (`document/sync.ts`).
    const props: ReturnType<typeof decodeNodeFromYjs> =
      nodeId === roomRoot || nodeId === graph.rootId ? omit(decoded, DOCUMENT_NODE_FIELDS) : decoded
    const node = graph.getNode(nodeId)
    if (node) {
      // Only what differs: joining a room replays every layer, and a layer that already reads the
      // same is no change, so it neither marks the document unsaved nor costs a redraw. The text
      // picture is a cache the decoder clears, so it goes along only with a real change.
      const { textPicture, ...fields } = props
      const changes = pickBy(fields, (value, key) => !isEqual(Reflect.get(node, key), value))
      if (isEmptyObject(changes)) return false
      graph.updateNode(nodeId, { ...changes, textPicture })
      return true
    }
    if (wait && isPagePending(readPage(ynode))) {
      waiting.hold(nodeId)
      const ydoc = getYdoc()
      const entries = readParentEntries(ynode)
      if (ydoc && entries) sharedTreeOf(ydoc).tree.setLayer(nodeId, entries, readOrderKey(ynode))
      return false
    }
    waiting.release(nodeId)
    const type = props.type
    if (!type) return false
    graph.createNodeWithId(nodeId, type, null, { ...props, childIds: [] })
    return true
  }

  /**
   * The new instances of a load whose components the room changed: those whose component, or a
   * component nested in it, took one of `touched`. The rest match the file, as the load built them.
   */
  function instancesToSync(graph: SceneGraph, outcome: FileLoadOutcome, touched: Set<string>) {
    const components = new Set<string>()
    const pending = [...touched]
    for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
      const component = graph.closest(id, (node) => node.type === 'COMPONENT')
      if (!component || components.has(component.id)) continue
      components.add(component.id)
      appendAll(pending, graph.instanceIndex.get(component.id) ?? [])
    }
    return outcome.newInstances.filter((id) => {
      const node = graph.getNode(id)
      const main = node ? instanceMainComponent(graph, node) : undefined
      return main !== undefined && components.has(main.id)
    })
  }

  /**
   * Settles a load from this peer's file with the room: the loaded layers the room holds take
   * its copy, those it holds otherwise give way, and the room's layers that waited for the load
   * join the graph. Returns what of the load to send to the room.
   */
  function settleLoad(load: FileLoad): FileLoadOutcome | null {
    const graph = getEditor().graph
    const ydoc = getYdoc()
    const ynodes = getYnodes()
    if (!ydoc || !ynodes) return null
    // Before this peer follows the room's root, a load is an edit like any other.
    if (sharedTreeOf(ydoc).rootId === null) {
      return { fromRoom: [], dropped: [], newInstances: [], send: load.edit, sentPages: [] }
    }
    const outcome = settleFileLoad(graph, ydoc, ynodes, load)
    /** Layers whose room copy differs from the file's, whose components instances must follow. */
    const touched = new Set<string>()
    for (const id of outcome.dropped) {
      const parentId = graph.getNode(id)?.parentId
      if (parentId) touched.add(parentId)
      if (graph.getNode(id)) graph.deleteNode(id)
    }
    const roomRoot = readRoot(ydoc.getMap('meta'))
    const changed = new Set(outcome.fromRoom)
    for (const id of outcome.fromRoom) {
      const ynode = ynodes.get(id)
      if (ynode && graph.getNode(id) && applyYnodeToGraph(graph, id, ynode, roomRoot))
        touched.add(id)
    }
    const shared = sharedTreeOf(ydoc)
    const built = new Set(outcome.fromRoom)
    const parentOf = (id: string) => shared.tree.parentOf(id)
    for (const id of waiting.takeReady(graph, ynodes, { parentOf, isPagePending, built })) {
      const ynode = ynodes.get(id)
      if (!ynode) continue
      applyYnodeToGraph(graph, id, ynode, roomRoot, false)
      // The tree placed it while it waited; placed again, it moves into the graph's parent.
      shared.tree.deleteLayer(id)
      changed.add(id)
      touched.add(id)
    }
    applySharedTree(shared, graph, ynodes, ydoc.getMap('meta'), changed, [])
    onApplied?.()
    return { ...outcome, newInstances: instancesToSync(graph, outcome, touched) }
  }

  /**
   * Syncs a load's new instances whose components the room changed, so they show the room's
   * components rather than the file's. What sync adds or removes is an edit of this peer's like
   * any other, and reaches the room as one.
   */
  function syncLoadedInstances(outcome: FileLoadOutcome) {
    const graph = getEditor().graph
    for (const id of outcome.newInstances) if (graph.getNode(id)) graph.syncInstance(id)
  }

  /**
   * Sends what of a load the room does not hold, and marks the pages it completes. Layers that
   * syncing the load's instances removed since are left out.
   */
  function sendLoad(outcome: FileLoadOutcome) {
    const ydoc = getYdoc()
    if (!ydoc) return
    const graph = getEditor().graph
    const send = createLocalEdit()
    for (const key of ['changed', 'placed', 'reordered', 'previousParents'] as const) {
      for (const id of outcome.send[key]) if (graph.getNode(id)) send[key].add(id)
    }
    ydoc.transact(() => {
      syncLocalEdit(send)
      markRoomPages(ydoc, outcome.sentPages)
    }, FILE_LOAD_ORIGIN)
  }

  /**
   * Writes the edits made before the room's root was known, once this peer's document follows
   * that root, as a stored document's tab does: what was drawn while the room loaded joins it.
   */
  function syncHeldBackEdits() {
    const ydoc = getYdoc()
    const rootId = ydoc ? readRoot(ydoc.getMap('meta')) : undefined
    if (!ydoc || rootId === undefined || isLocalEditEmpty(heldBack)) return
    const tree = sharedTreeOf(ydoc)
    if (tree.rootId === null) tree.setRoot(rootId)
    const edit = heldBack
    heldBack = createLocalEdit()
    syncLocalEdit(edit)
  }

  /**
   * Removes the layers under the document's root that the room does not hold. A stored document
   * opened in several tabs numbers its layers afresh each time, so its copies of layers the room
   * already has would otherwise sit beside the room's own.
   */
  function dropLayersOutsideRoom() {
    const graph = getEditor().graph
    const ynodes = getYnodes()
    if (!ynodes) return
    const outside: string[] = []
    const visit = (id: string) => {
      for (const childId of graph.getNode(id)?.childIds ?? []) {
        if (ynodes.has(childId)) visit(childId)
        else outside.push(childId)
      }
    }
    visit(graph.rootId)
    for (const id of outside) graph.deleteNode(id)
    // The page the tab was on may have been the file's own; it moves to one of the room's.
    if (outside.length > 0) onApplied?.()
  }

  return {
    syncNodeToYjs,
    syncLocalEdit,
    syncAllNodesToYjs,
    applyYjsToGraph,
    syncHeldBackEdits,
    dropLayersOutsideRoom,
    settleLoad,
    syncLoadedInstances,
    sendLoad
  }
}
