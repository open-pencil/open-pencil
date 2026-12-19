import { onScopeDispose } from 'vue'

import type { EditorEventName, EditorEvents } from '@open-pencil/core'

import { useEditor } from '#vue/editor/context'

/** Listens to an editor event until the scope ends; the returned function stops listening earlier. */
export function useEditorEvent<K extends EditorEventName>(
  event: K,
  handler: EditorEvents[K]
): () => void {
  const editor = useEditor()
  const stop = editor.onEditorEvent(event, handler)
  onScopeDispose(stop)
  return stop
}
