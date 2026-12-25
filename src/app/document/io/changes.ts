import { computed, ref } from 'vue'

import type { Editor } from '@open-pencil/core'
import type { HistoryChange } from '@open-pencil/scene-graph/undo'

/**
 * Stands for the history of a save whose state was not captured, which history never returns
 * to: no step has an empty id.
 */
const UNKNOWN_HISTORY = ''

/** History changes that edit the document: a step recorded, joined, undone, or redone. */
const EDITING_HISTORY_CHANGES: ReadonlySet<HistoryChange> = new Set([
  'record',
  'join',
  'undo',
  'redo'
])

/**
 * Content-only revisions: viewport repainting, layout, loading a page's layers, and recovery
 * never mark a document changed or saved. Autosave and recovery follow the same revision.
 *
 * Instances following their components after an edit or an undo are that change's results, not
 * edits of their own.
 *
 * A document whose history goes back to where it was saved, by undo or redo, is saved again,
 * unless something changed it outside the history since, such as a collaborator. An editor edit
 * records its step in the same task as the change, or, while text is being edited or an edit is
 * being coalesced, such as a picker drag, when that edit ends. A change no step follows within
 * its task, with neither of those open, is one made outside the history; one an open edit makes
 * waits for that edit's step. A change applied outside edits (`SceneGraph.runOutsideEdits`), such
 * as a collaborator's, is outside the history at once, even while an edit is open. An edit or batch that ends without one, rolled back, cancelled, or
 * changing nothing, undid what it changed, so the document is as the history says once no other
 * edit is still open. One that ends without a step but keeps its changes made them outside the
 * history.
 */
export function createDocumentChanges(editor: Editor) {
  const revision = ref(0)
  /** Counts layout's changes to layers, which are no edits. */
  const layoutRevision = ref(0)
  const savedRevision = ref(0)
  /**
   * When an edit, an undo, or a collaborator last changed the document here; null before one, and
   * again once another document replaces it. Opening a document, which clears its history, is no
   * edit.
   */
  const editedAt = ref<number | null>(null)
  /** The revision of the last change to the history, which accounts for the changes before it. */
  let historyRevision = 0
  /** The last edit or batch that ended without a step, undoing what it changed. */
  let discardRevision = 0
  /** The last content change, and the last one no history change accounted for. */
  let contentRevision = 0
  let outsideRevision = 0
  /** The last change made inside a batch still open, until its step or its rollback settles it. */
  let batchRevision = 0
  /**
   * Open edits that changed the document, by `UndoManager.currentEdit`: only an edit's own step or
   * discard, as it ends, settles its changes, whatever other steps are recorded or undone meanwhile.
   */
  const editsWithChanges = new Set<number>()
  /** Lets go of edits that have ended, so the set holds only edits still open. */
  function forgetEndedEdits() {
    for (const edit of editsWithChanges) {
      if (!editor.undo.isEditOpen(edit)) editsWithChanges.delete(edit)
    }
  }
  let graphReplacementRevision = 0
  /** The last change typed into text being edited, which only the text edit's own step settles. */
  let typingRevision = 0
  /** The id of the newest step when the document was saved, by which a copy finds it too. */
  let savedHistory: string | undefined = editor.undo.peekUndo()?.id
  /**
   * The history at each captured revision, for a save that finishes after later edits, with how
   * many saves in progress hold it.
   */
  const capturedHistory = new Map<number, { history: string | undefined; saves: number }>()
  /** How many changes the document already had elsewhere are being applied. */
  let adopting = 0

  function changedSince(saved: number, stepId: string | undefined): boolean {
    if (revision.value === saved) return false
    if (outsideRevision > saved || editor.undo.isDrafting) return true
    if (typingRevision > Math.max(historyRevision, saved)) return true
    if (contentRevision > Math.max(historyRevision, discardRevision, saved)) return true
    return editor.undo.peekUndo()?.id !== stepId
  }

  const dirty = computed(() => changedSince(savedRevision.value, savedHistory))

  const changed = () => {
    revision.value++
    outsideRevision = revision.value
  }
  /** A new document, opened or reloaded, has no edit here yet; its file's time stands. */
  const replaced = () => {
    editedAt.value = null
    changed()
  }
  const contentChanged = () => {
    if (editor.graph.isApplyingImportedState || editor.isSyncingComponents()) return
    // A room's changes, applied as no edit of ours, are still edits to the document.
    editedAt.value = Date.now()
    if (adopting > 0) return
    revision.value++
    contentRevision = revision.value
    const at = contentRevision
    if (editor.graph.isWritingOutsideEdits && !editor.undo.isReplaying) {
      outsideRevision = at
      return
    }
    // Text editing, coalesced edits, and edits that await record their step when they end.
    if (editor.undo.isRecording) {
      forgetEndedEdits()
      const edit = editor.undo.currentEdit
      if (edit !== undefined) editsWithChanges.add(edit)
      if (editor.undo.isBatching) batchRevision = at
      return
    }
    if (editor.state.editingTextId !== null) {
      typingRevision = at
      return
    }
    queueMicrotask(() => {
      if (historyRevision < at) outsideRevision = Math.max(outsideRevision, at)
    })
  }
  // Layout derives sizes and positions from the document; opening a page or loading a font
  // relays it out without an edit, and an edit that relays it out has already counted. A shader's
  // still frame follows its preset and size the same way, drawn again as a document opens.
  const updated = () => {
    if (editor.graph.isApplyingLayout || editor.isStoringShaderFrame()) layoutRevision.value++
    else contentChanged()
  }
  const historyChanged = (change: HistoryChange) => {
    revision.value++
    historyRevision = revision.value
    // Clearing or loading the history, as opening a document does, edits nothing, and neither
    // does a run that came back to where it started.
    if (EDITING_HISTORY_CHANGES.has(change)) editedAt.value = Date.now()
  }
  // An edit still open, such as an agent's call while the user cancels a drag, has changes no
  // step accounts for yet; its own step, or its own discard, settles them. A discard settles only
  // changes made inside edits: one made outside them still waits for its task's step, if any,
  // and text being typed waits for the text edit's step.
  const editDiscarded = () => {
    if (editor.undo.isRecording) return
    revision.value++
    discardRevision = revision.value
  }
  const unsubscribers = [
    editor.onEditorEvent('node:created', contentChanged),
    editor.onEditorEvent('node:updated', updated),
    editor.onEditorEvent('node:deleted', contentChanged),
    editor.onEditorEvent('node:reparented', contentChanged),
    editor.onEditorEvent('node:reordered', contentChanged),
    editor.onEditorEvent('graph:replaced', () => {
      replaced()
      graphReplacementRevision = revision.value
    }),
    editor.onEditorEvent('history:changed', historyChanged),
    editor.onEditorEvent('edit:discarded', editDiscarded),
    editor.onEditorEvent('edit:unrecorded', changed)
  ]

  /**
   * The current revision with the history at it, by the newest step's id, for a save that marks
   * it saved when it finishes. A check that only compares revisions uses `revision`.
   */
  function capture() {
    const captured = capturedHistory.get(revision.value)
    // A save taken in the middle of an edit, such as a connector being drawn or an agent's call
    // that awaits, holds changes no step accounts for: neither the edit's step nor giving it up
    // brings the document back to it. A batch's changes are settled before any other step.
    forgetEndedEdits()
    const unfinished =
      editsWithChanges.size > 0 ||
      (editor.undo.isBatching && batchRevision > Math.max(historyRevision, discardRevision))
    if (captured) captured.saves++
    else {
      const history = unfinished ? UNKNOWN_HISTORY : editor.undo.peekUndo()?.id
      capturedHistory.set(revision.value, { history, saves: 1 })
    }
    return revision.value
  }

  return {
    hasUnsavedChanges: () => dirty.value,
    // A pending import has no saved source yet. Its installed graph is the baseline for edits.
    hasUnsavedDocumentEdits: () =>
      savedRevision.value < graphReplacementRevision
        ? changedSince(graphReplacementRevision, undefined)
        : dirty.value,
    revision: () => revision.value,
    layoutRevision: () => layoutRevision.value,
    editedAt: () => editedAt.value,
    capture,
    markSaved: (version = capture()) => {
      const captured = capturedHistory.get(version)
      savedHistory = captured ? captured.history : UNKNOWN_HISTORY
      // A later save still in progress, such as a manual save overlapping an autosave, keeps its own,
      // and so does another save of this revision.
      for (const earlier of capturedHistory.keys()) {
        if (earlier < version) capturedHistory.delete(earlier)
      }
      if (captured && --captured.saves === 0) capturedHistory.delete(version)
      savedRevision.value = version
    },
    /** Lets go of a save's capture when the save failed or was cancelled. */
    release: (version: number) => {
      const captured = capturedHistory.get(version)
      if (captured && --captured.saves === 0) capturedHistory.delete(version)
    },
    markChanged: changed,
    /** Applies changes the document already has elsewhere, such as its room's, as no edit. */
    adopt: <T>(apply: () => T): T => {
      adopting++
      try {
        return apply()
      } finally {
        adopting--
      }
    },
    dispose: () => {
      for (const unsubscribe of unsubscribers) unsubscribe()
    }
  }
}
