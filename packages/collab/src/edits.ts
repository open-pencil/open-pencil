import type * as Y from 'yjs'

import type { CollabEditor } from './editor'
import { createFileLoad, isFileLoadEmpty, type FileLoad } from './file-pages'
import type { YNodes } from './shared-tree/fields'
import { createLocalEdit, isLocalEditEmpty, type LocalEdit } from './shared-tree/sync'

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
