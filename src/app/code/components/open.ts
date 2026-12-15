import type { Editor } from '@open-pencil/core'

import { drawStaleCodeInstances } from '@/app/code/components/instances'
import type { EditorPreparationEventEmitter } from '@/app/editor/preparation/events'
import { opensDocument } from '@/app/editor/preparation/opened'
import { toast } from '@/app/shell/ui'

/**
 * Draws a document's undrawn code instances once it has opened in `editor`: one made where
 * components cannot render, as the CLI makes it, has no layers until then. A component that
 * fails to render says why.
 */
export function drawCodeInstancesOnOpen(
  editor: Editor,
  preparations: Pick<EditorPreparationEventEmitter, 'on'>
): void {
  preparations.on('preparation:finished', (result) => {
    if (result.status !== 'completed' || !opensDocument(result.kind)) return
    void (async () => {
      for (const failure of await drawStaleCodeInstances(editor)) toast.error(failure)
    })()
  })
}
