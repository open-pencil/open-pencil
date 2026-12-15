import { useDebounceFn } from '@vueuse/core'

import type { Editor, EditorUndoStep } from '@open-pencil/core'
import {
  codeComponentKey,
  codeSlotBoxes,
  readCodeComponent
} from '@open-pencil/scene-graph/code-components'

import { drawStaleCodeInstances, onProjectChanged } from '@/app/code/components/instances'
import type { EditorPreparationEventEmitter } from '@/app/editor/preparation/events'
import { opensDocument } from '@/app/editor/preparation/opened'
import { toast } from '@/app/shell/ui'

/** How long a project's changes rest before its components are drawn again. */
const PROJECT_REDRAW_DELAY_MS = 200

/**
 * Keeps a document's code instances drawn in `editor`. One made where components cannot render,
 * as the CLI makes it, is drawn once the document has opened. One whose slot content an edit
 * changed is drawn again within that edit's undo step. A component that fails to render says why
 * once, and is tried again when what it renders from changes. A project's components are drawn
 * again when its files change.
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
  const draw = async (joinStep?: EditorUndoStep, project = false) => {
    const failures = await drawStaleCodeInstances(editor, {
      joinStep,
      project,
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
  // A project's files change in bursts, as a save touches several: one redraw follows them.
  const drawProject = useDebounceFn(() => {
    failed.clear()
    return draw(undefined, true)
  }, PROJECT_REDRAW_DELAY_MS)
  onProjectChanged(() => void drawProject())
}
