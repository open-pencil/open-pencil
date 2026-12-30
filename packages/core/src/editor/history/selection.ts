/**
 * What undo and redo select: nothing on the page the edit changed, the selection as it stands
 * less layers that no longer exist, or what was selected on each side of the edit.
 */
export type SelectionChange =
  | 'clear'
  | 'keep'
  | { before: string[]; after: string[]; canvasRootId?: string }
