import type { createNodeActions } from '#core/editor/nodes/actions'
import type { createSelectionActions } from '#core/editor/selection'
import type { createUndoActions } from '#core/editor/undo'

type SelectionActions = ReturnType<typeof createSelectionActions>
type NodeActions = ReturnType<typeof createNodeActions>
type UndoActions = ReturnType<typeof createUndoActions>

/**
 * `flushNudge` commits a run of arrow keys still being coalesced, so undo right after it undoes
 * the run, not the edit before it. `cancelNodePreviews` drops an edit still being dragged, which
 * would otherwise put back, or record, what undo and redo changed under it.
 */
export function createUndoBridge(
  undoActions: UndoActions,
  selection: SelectionActions,
  { flushNudge, cancelNodePreviews }: Pick<NodeActions, 'flushNudge' | 'cancelNodePreviews'>
) {
  return {
    commitMove: undoActions.commitMove,
    commitMoveWithReparent: undoActions.commitMoveWithReparent,
    commitDuplicateMove: undoActions.commitDuplicateMove,
    discardDuplicateMove: undoActions.discardDuplicateMove,
    commitResize: undoActions.commitResize,
    commitGroupResize: undoActions.commitGroupResize,
    commitNodeUpdate: undoActions.commitNodeUpdate,
    undoAction: () => {
      cancelNodePreviews()
      flushNudge()
      undoActions.undoAction(selection.validateEnteredContainer)
    },
    redoAction: () => {
      cancelNodePreviews()
      flushNudge()
      undoActions.redoAction(selection.validateEnteredContainer)
    },
    snapshotPage: undoActions.snapshotPage,
    restorePageFromSnapshot: undoActions.restorePageFromSnapshot,
    recordEdit: <T>(options: Parameters<UndoActions['recordEdit']>[0], run: () => T): T => {
      // A response to a step comes after a nudge made since, which is the newer step once recorded.
      if (options.joinStep) flushNudge()
      return undoActions.recordEdit(options, run)
    },
    recordEditAsync: undoActions.recordEditAsync,
    restoreDocumentChange: undoActions.restoreDocumentChange,
    pushUndoEntry: undoActions.pushUndoEntry,
    pushUndoStep: undoActions.pushUndoStep
  }
}
