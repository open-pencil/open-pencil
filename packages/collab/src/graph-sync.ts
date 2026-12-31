import { isEmptyObject, isEqual, omit, pickBy } from 'es-toolkit'
import * as Y from 'yjs'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { siblingOrderKeys } from '@open-pencil/scene-graph/order-keys'
import { layerImageHashes } from '@open-pencil/scene-graph/transfer'

import type { CollabEditor } from './editor'
import {
  createHeldBackLayers,
  isLayerEdited,
  loadedInstancesToSync,
  markEditedLayers,
  markRoomPages,
  settleFileLoad,
  type FileLoad,
  type FileLoadOutcome,
  type SettledLoad
} from './file-pages'
import { hasLegacyInstanceLayers, migrateRoomInstanceLayers } from './instance-layers'
import {
  decodeNodeFromYjs,
  DOCUMENT_NODE_FIELDS,
  leavesFigmaMetadataToFile,
  sharesAddedLayerMetadata,
  syncEncodedNodeToYMap,
  type NodeMetadataMode
} from './node/codec'
import type { YImages } from './remote-changes'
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
  layersOutsideRoom,
  mergeLocalEdit,
  pageOf,
  recordLocalLayers,
  writeLocalPlacement,
  type LocalEdit,
  type SharedTree
} from './shared-tree/sync'
import { logCollabSyncError } from './sync-errors'

type YjsGraphSyncOptions = {
  getEditor: () => CollabEditor
  getYdoc: () => Y.Doc | null
  getYnodes: () => YNodes | null
  getYimages: () => YImages | null
  /** Takes an image a layer uses to share some other way; false writes its bytes into the room. */
  shareImage?: (name: string, bytes: Uint8Array) => boolean
  /**
   * Whether every peer opens the same stored file, as in a Cloud document. The room then leaves
   * out the Figma metadata and text outlines that file holds.
   */
  fileBacked?: boolean
  setSuppressYjsEvents: (value: boolean) => void
  /**
   * Called after the room's layers reach the graph, which may have removed some, such as the page
   * the editor shows.
   */
  onApplied?: () => void
}

function metadataMode(
  node: SceneNode,
  ynode: Y.Map<unknown> | undefined,
  fromFile: boolean,
  fileBacked: boolean
): NodeMetadataMode {
  if (!fileBacked) return 'full'
  if (ynode) return sharesAddedLayerMetadata(ynode) ? 'shared' : 'file'
  // A layer a peer adds or pastes may carry Figma metadata that no other peer's file holds.
  if (!fromFile && (node.source.format === 'fig' || (node.derivedTextGlyphs?.length ?? 0) > 0))
    return 'shared'
  return 'file'
}

export function createYjsGraphSync({
  getEditor,
  getYdoc,
  getYnodes,
  getYimages,
  shareImage,
  fileBacked = false,
  setSuppressYjsEvents,
  onApplied
}: YjsGraphSyncOptions) {
  let shared: SharedTree | null = null
  /** Edits made before this peer knew the room's root, which the room did not take. */
  let heldBack = createLocalEdit()
  /** Loads from the file made before then, settled with the room once its root is known. */
  let heldBackLoads: FileLoad[] = []
  const isPagePending = (pageId: string | undefined): pageId is string =>
    pageId !== undefined && getEditor().isPagePending?.(pageId) === true
  /** Whether this peer's file builds the layer yet; without an answer, any on a pending page. */
  const fileBuilds = (id: string, pageId: string | undefined) => {
    const editor = getEditor()
    return editor.isLayerPending ? editor.isLayerPending(id) : isPagePending(pageId)
  }
  /** The room's file layers on pages this peer has not loaded from its file yet. */
  const waiting = createHeldBackLayers({
    loadPage: (pageId) =>
      getYdoc() && isPagePending(pageId) ? getEditor().loadPage?.(pageId) : undefined,
    askFile: (id) => {
      const editor = getEditor()
      const ydoc = getYdoc()
      if (!ydoc || !editor.pageOfPendingLayer) return undefined
      const graph = editor.graph
      const current = () => getYdoc() === ydoc && getEditor().graph === graph
      return { page: editor.pageOfPendingLayer(id), current }
    },
    isUnbuilt: (id) => fileBuilds(id, undefined),
    isEdited: (id) => {
      const ydoc = getYdoc()
      return ydoc !== null && isLayerEdited(ydoc, id)
    },
    inRoom: (id) => getYnodes()?.has(id) === true
  })

  function sharedTreeOf(ydoc: Y.Doc): SharedTree {
    if (shared?.ydoc !== ydoc) {
      shared = createSharedTree(ydoc, () => getEditor().graph, getYnodes)
    }
    return shared
  }

  function writeNode(graph: SceneGraph, ynodes: YNodes, nodeId: string, fromFile = true): void {
    const node = graph.getNode(nodeId)
    if (!node) return
    let ynode = ynodes.get(nodeId)
    const metadata = metadataMode(node, ynode, fromFile, fileBacked)
    if (!ynode) {
      ynode = new Y.Map()
      ynodes.set(nodeId, ynode)
    }
    syncEncodedNodeToYMap(
      node,
      ynode,
      nodeId === graph.rootId ? DOCUMENT_NODE_FIELDS : [],
      metadata
    )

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

  /** Writes one local edit, fields, deletions, and places, marking its layers unless a load. */
  function syncLocalEdit(edit: LocalEdit, load = false) {
    const graph = getEditor().graph
    const ydoc = getYdoc()
    const ynodes = getYnodes()
    if (!ydoc || !ynodes) return
    const tree = sharedTreeOf(ydoc)
    if (tree.rootId === null && !load) mergeLocalEdit(heldBack, edit)
    setSuppressYjsEvents(true)
    try {
      ydoc.transact(() => {
        const deletedFromRoom: string[] = []
        for (const id of edit.deleted) {
          if (graph.getNode(id)) {
            // Deleted and restored within the edit, as an undo can.
            edit.changed.add(id)
            edit.placed.add(id)
            continue
          }
          if (ynodes.has(id)) deletedFromRoom.push(id)
          ynodes.delete(id)
          tree.tree.deleteLayer(id)
        }
        keepSharedLayers(tree, graph, edit)
        for (const id of edit.changed) writeNode(graph, ynodes, id, load)
        for (const id of edit.placed) if (!ynodes.has(id)) writeNode(graph, ynodes, id, load)
        writeLocalPlacement(tree, graph, ynodes, ydoc.getMap('meta'), edit)
        if (!load) markEditedLayers(ydoc, graph, ynodes, edit, deletedFromRoom)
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
      heldBackLoads = []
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
    for (const nodeId of gone) waiting.release(nodeId, isLayerEdited(ydoc, nodeId))
    // Moves go first, so a layer moved out of a deleted parent survives the deletion.
    applySharedTree(sharedTreeOf(ydoc), editor.graph, ynodes, ydoc.getMap('meta'), changed, gone)
    for (const nodeId of gone) editor.graph.deleteNode(nodeId)
    for (const nodeId of changed) holdIfUnplaced(editor.graph, nodeId, ynodes, ydoc)
    // A page load a peer's edit asked for earlier may have failed; the room's change retries it.
    waiting.retry()
    onApplied?.()
    return hasLegacyInstanceLayers(editor.graph, changed)
  }

  /**
   * A layer the room puts under a layer that waits for its page waits with it, children and all,
   * for that page, as a layer a peer added to it or moved into it does; so does a new layer the
   * room leaves outside the graph on a page this peer has not loaded.
   */
  function holdIfUnplaced(graph: SceneGraph, nodeId: string, ynodes: YNodes, ydoc: Y.Doc) {
    const ynode = ynodes.get(nodeId)
    const node = graph.getNode(nodeId)
    if (!ynode || !node || nodeId === graph.rootId) return
    const parentId = sharedTreeOf(ydoc).tree.parentOf(nodeId)
    if (parentId && waiting.has(parentId)) {
      waiting.holdSubtree(graph, ynodes, nodeId, waiting.pageOf(parentId))
    } else if (node.parentId === null && isPagePending(readPage(ynode))) {
      waiting.holdSubtree(graph, ynodes, nodeId)
    }
  }

  /**
   * Applies a layer's own fields; `applySharedTree` places it in the tree afterwards. A new layer
   * the file builds, as a page this peer has not loaded from it yet holds it, waits for that page,
   * so the file's copy of it is never built, nor saved, beside it. The room's tree still places
   * it, so it joins where concurrent moves and deletions leave it. A layer the file does not have,
   * such as a new style, joins at once.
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
      if (fields.source && leavesFigmaMetadataToFile(ynode) && node.source.format === 'fig') {
        fields.source = { ...fields.source, fig: node.source.fig }
      }
      // The graph itself clears these outlines when the change alters the text.
      if (fileBacked && !sharesAddedLayerMetadata(ynode) && !ynode.has('derivedTextGlyphs')) {
        delete fields.derivedTextGlyphs
      }
      const changes = pickBy(fields, (value, key) => !isEqual(Reflect.get(node, key), value))
      if (isEmptyObject(changes)) return false
      graph.updateNode(nodeId, { ...changes, textPicture })
      return true
    }
    const pageId = readPage(ynode)
    if (wait && fileBuilds(nodeId, pageId)) {
      // The file builds it on the page it waited for, or on the room's while that is pending.
      const waitsFor = waiting.pageOf(nodeId) ?? pageId
      waiting.hold(nodeId, waitsFor)
      // Placed on a page this peer has, a peer moved it off its own: the file says which.
      if (!isPagePending(waitsFor)) waiting.locate(nodeId)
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
   * Settles a load from this peer's file with the room: the loaded layers the room holds take
   * its copy, those it holds otherwise give way, and the room's layers that waited for the load
   * join the graph. Returns what of the load to send to the room.
   */
  function settleLoad(load: FileLoad): SettledLoad | null {
    const graph = getEditor().graph
    const ydoc = getYdoc()
    const ynodes = getYnodes()
    if (!ydoc || !ynodes) return null
    // Before this peer knows the room's document, the load waits to be settled with it: sent
    // now, the file's copy would overwrite what peers changed of the same layers.
    if (sharedTreeOf(ydoc).rootId === null) {
      heldBackLoads.push(load)
      return null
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
    const options = { parentOf, isPagePending, built }
    for (const id of waiting.takeReady(graph, ynodes, options)) {
      const ynode = ynodes.get(id)
      if (!ynode) continue
      applyYnodeToGraph(graph, id, ynode, roomRoot, false)
      // The tree placed it while it waited; placed again, it moves into the graph's parent.
      shared.tree.deleteLayer(id)
      changed.add(id)
      touched.add(id)
    }
    applySharedTree(shared, graph, ynodes, ydoc.getMap('meta'), changed, [])
    waiting.locateUnbuilt(isPagePending)
    waiting.retry()
    onApplied?.()
    return {
      ...outcome,
      newInstances: loadedInstancesToSync(graph, outcome.newInstances, touched),
      legacy: hasLegacyInstanceLayers(graph, changed)
    }
  }

  /**
   * Converts the room's layers a load brought in that are in the shape earlier rooms shared, as
   * a collaborator's change does, and syncs the load's new instances whose components the room
   * changed, so they show the room's components rather than the file's. What either changes is
   * an edit of this peer's like any other, and reaches the room as one.
   */
  function syncLoadedInstances(outcome: SettledLoad) {
    const graph = getEditor().graph
    if (outcome.legacy) migrateRoomInstanceLayers(graph)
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
      syncLocalEdit(send, true)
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
   * The loads from the file made before the room's root was known, to settle with the room once
   * this peer's document follows that root, as any later load is: the room's copy of a layer
   * wins, and what the room lacks is sent as loaded, which marks no layer as a peer's edit.
   */
  function takeHeldBackLoads(): FileLoad[] {
    const ydoc = getYdoc()
    const rootId = ydoc ? readRoot(ydoc.getMap('meta')) : undefined
    if (!ydoc || rootId === undefined) return []
    const tree = sharedTreeOf(ydoc)
    if (tree.rootId === null) tree.setRoot(rootId)
    const loads = heldBackLoads
    heldBackLoads = []
    return loads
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
    const outside = layersOutsideRoom(graph, ynodes)
    for (const id of outside) graph.deleteNode(id)
    // The page the tab was on may have been the file's own; it moves to one of the room's.
    if (outside.length > 0) onApplied?.()
  }

  /**
   * Whether this peer places its edits in the room's tree, as it does once it follows the root
   * the room records and that root is its document's: before that it holds them back.
   */
  function followsRoomRoot(): boolean {
    const ydoc = getYdoc()
    const rootId = ydoc ? sharedTreeOf(ydoc).rootId : null
    return rootId !== null && rootId === getEditor().graph.rootId
  }

  return {
    followsRoomRoot,
    syncNodeToYjs,
    syncLocalEdit,
    syncAllNodesToYjs,
    applyYjsToGraph,
    followEditedLayers: (ids: string[]) => waiting.followEdited(ids),
    syncHeldBackEdits,
    takeHeldBackLoads,
    dropLayersOutsideRoom,
    settleLoad,
    syncLoadedInstances,
    sendLoad,
    settlePages: () => waiting.settle()
  }
}
