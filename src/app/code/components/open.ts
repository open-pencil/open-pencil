import type { Editor, EditorUndoStep } from '@open-pencil/core'
import {
  codeComponentKey,
  codeSlotBoxes,
  readCodeComponent
} from '@open-pencil/scene-graph/code-components'

import { drawStaleCodeInstances } from '@/app/code/components/instances'
import type { EditorPreparationEventEmitter } from '@/app/editor/preparation/events'
import { opensDocument } from '@/app/editor/preparation/opened'
import { toast } from '@/app/shell/ui'

/**
 * Keeps a document's code instances drawn in `editor`. One made where components cannot render,
 * as the CLI makes it, is drawn once the document has opened. One whose slot content an edit
 * changed is drawn again within that edit's undo step. A component that fails to render says why
 * once, and is tried again when what it renders from changes.
 */
export function keepCodeInstancesDrawn(
  editor: Editor,
  preparations: Pick<EditorPreparationEventEmitter, 'on'>
): void {
  /** What each instance whose component failed had then, so the same render is not retried. */
  const failed = new Map<string, string>()
  const state = (id: string): string | undefined => {
    const node = editor.graph.getNode(id)
    const component = node && readCodeComponent(node)
    return component ? codeComponentKey(component, codeSlotBoxes(editor.graph, id)) : undefined
  }
  const draw = async (joinStep?: EditorUndoStep) => {
    const failures = await drawStaleCodeInstances(editor, {
      joinStep,
      skip: (instance) => failed.has(instance.id) && failed.get(instance.id) === state(instance.id)
    })
    for (const failure of failures) {
      const key = state(failure.id)
      if (key) failed.set(failure.id, key)
      toast.error(failure.message)
    }
  }
  preparations.on('preparation:finished', (result) => {
    if (result.status !== 'completed' || !opensDocument(result.kind)) return
    failed.clear()
    void draw()
  })
  editor.onEditorEvent('history:changed', (change, step) => {
    if (change === 'record' && step) void draw(step)
  })
}
