import { isEqual } from 'es-toolkit'

import type { EnabledLibraryBinding } from '@open-pencil/scene-graph'

import type { EditorStore } from '@/app/editor/session'

/**
 * Changes which libraries `editor`'s document uses, and where it finds them, outside its edit
 * history, as turning a library on or locating its file does; a change is the document's to save,
 * as an edit is, so autosave writes it and closing the document asks first.
 */
export function changeLibraryBindings(
  editor: EditorStore,
  change: (bindings: Map<string, EnabledLibraryBinding>) => void
): void {
  const before = structuredClone(editor.graph.enabledLibraries)
  editor.updateEnabledLibraries(change)
  if (!isEqual(before, editor.graph.enabledLibraries)) editor.markDocumentChanged()
}
