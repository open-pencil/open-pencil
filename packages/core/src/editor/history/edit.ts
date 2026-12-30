import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import {
  captureDocumentChange,
  documentChangeFromFields,
  documentChangeFromStates,
  emptyDocumentChange,
  isEmptyDocumentChange,
  type DocumentChange,
  type FieldEdit
} from '#core/editor/history/document-change'
import { applyDocumentChange, restoreDocumentChange } from '#core/editor/history/restore'
import type { SelectionChange } from '#core/editor/history/selection'
import { documentStep, type EditorUndoEntry } from '#core/editor/history/step'
import type { EditorContext } from '#core/editor/types'

export interface RecordEditOptions {
  /** The undo step's label. */
  label: string
  /** The page the edit is made from; it is recorded wherever in the document it lands. */
  pageId?: string
  /** False for an edit that records its own steps, such as an atomic tool's. */
  push?: boolean
  /**
   * Steps that share this key, one after another, are one step, as the edits a source editor
   * applies while someone types are: undo takes the whole run back.
   */
  coalesceKey?: string
  /**
   * What undo and redo select on the page the edit changed: nothing (`clear`, the default), the
   * selection as it is then (`keep`), as a property edit leaves it, or what was selected before
   * the edit and what it left selected (`restore`), as Figma does after Group or Ungroup; `before`
   * names what undo selects instead, as a layer the edit removes, and redo selects what it left.
   */
  selection?:
    | 'clear'
    | 'keep'
    | 'restore'
    | { before: readonly string[]; after?: readonly string[]; canvasRootId?: string }
  /**
   * Records the step on its own, settling any batch first, rather than as part of an open batch.
   * An edit that finishes after an await needs this: a batch open by then belongs to another
   * edit, such as a picker drag. `recordEditAsync` always does.
   */
  ownStep?: boolean
  /**
   * The step this edit responds to, which it joins rather than recording one, as a host snapping
   * a dropped layer into place does: undo and redo take both back together. `history:changed`
   * passes the step it recorded. Once that step is no longer the newest, undone or followed by
   * another, or while a batch is open, the response comes too late: its changes are undone and
   * nothing is recorded.
   */
  joinStep?: EditorUndoEntry
  /**
   * Receives what the edit changed, before its step closes; an edit that failed changed nothing,
   * as it is rolled back.
   */
  onRecorded?: (change: DocumentChange) => void
}

/** An edit that awaits records a step of its own: what it would join can move on meanwhile. */
export type AsyncRecordEditOptions = Omit<RecordEditOptions, 'joinStep'>

/** How many synchronous edits are being recorded on each graph, innermost included. */
const recording = new WeakMap<SceneGraph, number>()

/** Whether an edit made inside another can leave its changes to the outer edit's step. */
function foldsIntoOuterEdit(options: RecordEditOptions): boolean {
  return !options.joinStep && !options.onRecorded && options.push !== false && !options.ownStep
}

function begin(ctx: EditorContext, options: RecordEditOptions) {
  const pageId = options.pageId ?? ctx.state.currentPageId
  const requested = options.selection ?? 'clear'
  const policy = typeof requested === 'string' ? requested : 'restore'
  const selectedBefore =
    typeof requested === 'string' ? [...ctx.state.selectedIds] : [...requested.before]
  const graph = ctx.graph
  // Set when layers the edit names are renamed while it waits, as by another edit's switch.
  let untracked = false
  const finish = captureDocumentChange(graph, pageId, () => {
    untracked = true
  })
  const selection = (): SelectionChange => {
    if (policy !== 'restore') return policy
    const explicit = typeof requested === 'object' ? requested : undefined
    return {
      before: selectedBefore,
      after: [...(explicit?.after ?? ctx.state.selectedIds)],
      ...(explicit?.canvasRootId ? { canvasRootId: explicit.canvasRootId } : {})
    }
  }
  /** Ends the edit; true when it left no step, rolled back or changing nothing. */
  return (failed: boolean): boolean => {
    const change = finish()
    // An edit that ends after the editor replaced its document, as one awaiting a download can,
    // changed that document, not the one open now: no step of it enters the history, and a
    // failure is rolled back in the document it changed.
    if (ctx.graph !== graph) {
      if (failed && !isEmptyDocumentChange(change)) applyDocumentChange(graph, change, 'before')
      options.onRecorded?.(emptyDocumentChange(pageId))
      return true
    }
    // An edit whose layers were renamed while it waited names them by ids others hold now: no
    // step of it enters the history, and a failure is not rolled back onto those layers.
    if (untracked) {
      // Layers it renamed itself keep ids that no step records, so the steps before, which name
      // them by the ids they had, would undo onto whichever layer holds those ids by then.
      if (change.renames.length > 0) ctx.undo.clear()
      options.onRecorded?.(emptyDocumentChange(pageId))
      // What it changed stays, outside the history, rather than being undone as a discard's is.
      // The change cannot tell: it lost the layers renamed away from it.
      ctx.emitEditorEvent('edit:unrecorded')
      return false
    }
    // A response whose step has moved on would change a document that is no longer the one it
    // answered, so it goes back as a failed edit does.
    const stale =
      options.joinStep !== undefined &&
      (ctx.undo.peekUndo() !== options.joinStep || ctx.undo.isBatching)
    // A failed edit leaves nothing half done: what it changed goes back, and no step is left.
    if (failed || stale) {
      if (!isEmptyDocumentChange(change)) {
        restoreDocumentChange(ctx, change, 'before', selection())
      }
      options.onRecorded?.(emptyDocumentChange(pageId))
      return true
    }
    // An edit that records its own step, such as an atomic tool's, reports its own outcome.
    if (options.push === false) {
      options.onRecorded?.(change)
      return false
    }
    // An edit that changed nothing, such as a read-only script, leaves no empty step behind.
    if (!isEmptyDocumentChange(change)) {
      // The step holds the change and the selection ids, nothing of this edit's scope.
      const entry = documentStep(options.label, change, selection(), options.coalesceKey)
      if (options.joinStep) ctx.undo.extendLastStep(entry)
      else if (options.ownStep) ctx.undo.pushStep(entry)
      else ctx.undo.push(entry)
    }
    options.onRecorded?.(change)
    return isEmptyDocumentChange(change)
  }
}

/**
 * Runs a synchronous edit as one undo step of everything it changed in the document. One that
 * throws part way is rolled back and leaves no step. Its step is recorded in the same task as its
 * changes, as the document's unsaved state expects of an edit, and joins a batch open around it.
 */
export function recordEdit<T>(ctx: EditorContext, options: RecordEditOptions, run: () => T): T {
  // Inside another synchronous edit, such as Scale run by a slide resize, the outer edit records
  // these changes as its own; a step of their own would hold them twice.
  // It still records what it changes, so a failure that the outer edit catches is rolled back.
  const nested = (recording.get(ctx.graph) ?? 0) > 0 && foldsIntoOuterEdit(options)
  const finish = begin(ctx, nested ? { ...options, push: false } : options)
  const graph = ctx.graph
  recording.set(graph, (recording.get(graph) ?? 0) + 1)
  // Open while it runs, so its changes wait for its step rather than count as outside history.
  const close = ctx.undo.openEdit()
  let failed = true
  let discarded = false
  try {
    const result = run()
    failed = false
    return result
  } finally {
    recording.set(graph, (recording.get(graph) ?? 1) - 1)
    try {
      discarded = finish(failed)
    } finally {
      close()
    }
    if (discarded) ctx.undo.discardEdit()
  }
}

/**
 * Runs an edit that awaits before it finishes, such as an agent's tool call that loads fonts or
 * runs a layout, as one undo step; one that rejects is rolled back and leaves no step. The edit
 * stays open until its step is recorded, so the changes it makes meanwhile count as its own
 * rather than as edits outside the history. A collaborator's change and an undo or redo run
 * outside it (`SceneGraph.runOutsideEdits`); another edit made while it runs, such as the user's,
 * lands in the same step unless the edit waits outside itself (`SceneGraph.waitOutsideEdit`):
 * nothing else tells whose write is whose across an await. An edit
 * that can compute first and apply in one go records only the apply with `recordEdit` instead.
 */
export async function recordEditAsync<T>(
  ctx: EditorContext,
  options: AsyncRecordEditOptions,
  run: () => Promise<T>
): Promise<T> {
  // The step it would join can be undone or followed by another while it awaits.
  if ('joinStep' in options) {
    throw new TypeError('recordEditAsync records a step of its own; join a step with recordEdit')
  }
  // Capturing can throw; the edit opens only once it has, so a failure never leaves it open.
  const finish = begin(ctx, { ...options, ownStep: true })
  const close = ctx.undo.openEdit()
  let failed = true
  let discarded = false
  try {
    const result = await run()
    failed = false
    return result
  } finally {
    try {
      discarded = finish(failed)
    } finally {
      close()
    }
    // Reported once the edit has closed, so the unsaved state sees whether another is open.
    if (discarded) ctx.undo.discardEdit()
  }
}

export interface RecordMadeEditOptions {
  label: string
  /** The page the edit was made from, if it finished while a different page was shown. */
  pageId?: string
  /** What undo and redo select; `keep` by default, as an edit made by dragging leaves it. */
  selection?: SelectionChange
  coalesceKey?: string
  /**
   * Joins the newest step, or the batch open around it, rather than recording one, as changes an
   * editor makes in response to a step do (`UndoManager.extendLastStep`).
   */
  joinLastStep?: boolean
  /** An asynchronous edit records separately from a batch that opened while it was waiting. */
  ownStep?: boolean
}

/**
 * Records an edit already made, from what it changed, as a drag that writes as it goes records
 * once it lands. A change of nothing records nothing; false then, or when there was no step to
 * join.
 */
export function recordMadeChange(
  ctx: EditorContext,
  options: RecordMadeEditOptions,
  change: DocumentChange
): boolean {
  if (isEmptyDocumentChange(change)) return false
  const entry = documentStep(
    options.label,
    change,
    options.selection ?? 'keep',
    options.coalesceKey
  )
  if (options.joinLastStep) return ctx.undo.extendLastStep(entry)
  if (options.ownStep) ctx.undo.pushStep(entry)
  else ctx.undo.push(entry)
  return true
}

/** Records an edit already made that rewrote layers' fields, given what they held before it. */
export function recordFieldEdits(
  ctx: EditorContext,
  options: RecordMadeEditOptions,
  edits: Iterable<FieldEdit>
): boolean {
  const change = documentChangeFromFields(ctx.graph, ctx.state.currentPageId, edits)
  return recordMadeChange(ctx, options, change)
}

/**
 * Records an edit already made from the layers it touched as they were before it, whole, with
 * the child lists of parents it moved layers between, and the ids of every layer it created.
 */
export function recordLayerStates(
  ctx: EditorContext,
  options: RecordMadeEditOptions,
  previous: ReadonlyMap<string, SceneNode>,
  createdIds: Iterable<string> = [],
  placed?: ReadonlySet<string>
): boolean {
  const pageId = options.pageId ?? ctx.state.currentPageId
  const change = documentChangeFromStates(ctx.graph, pageId, previous, createdIds, placed)
  return recordMadeChange(ctx, options, change)
}
