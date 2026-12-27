import { uniq } from 'es-toolkit'

import { ReadOnlyDocumentError, resolveEditorProfile, type Editor } from '@open-pencil/core'
import { inspectedFrame } from '@open-pencil/scene-graph/generated'
import { createMutex } from '@open-pencil/std/async'

/** Refuses a change to a document that is only read. */
export function assertEditable(editor: Editor): void {
  if (!resolveEditorProfile(editor.state).edits) throw new ReadOnlyDocumentError()
}

/** Changes to a component take turns, so a slow render never lands over a later one. */
export const componentChanges = createMutex()

/**
 * The selection with each rendered layer of the instances in `redrawn` given as its instance: a
 * render replaces those layers, and its component stays selected.
 */
function selectionPastRedraw(editor: Editor, redrawn: (instanceId: string) => boolean): string[] {
  return uniq(
    [...editor.state.selectedIds].map((id) => {
      const node = editor.graph.getNode(id)
      const frame = node && inspectedFrame(editor.graph, node)
      return frame && redrawn(frame.id) ? frame.id : id
    })
  )
}

/**
 * Records `draw`, which replaces what instances rendered, as the document's own step: it runs
 * also while a rendered layer is selected to be read, and leaves that layer's instance selected.
 */
export function recordRedraw(
  editor: Editor,
  options: Parameters<Editor['recordEdit']>[0],
  redrawn: (instanceId: string) => boolean,
  draw: () => void
): void {
  const selected = selectionPastRedraw(editor, redrawn)
  editor.asHost(() => editor.recordEdit(options, draw))
  if (selected.some((id) => !editor.state.selectedIds.has(id))) editor.select(selected)
  editor.requestRender()
}
