import { useDebounceFn } from '@vueuse/core'

import type { Editor } from '@open-pencil/core'
import { staleCodeInstances } from '@open-pencil/core/code-components'
import {
  codeComponentKey,
  codeSlotBoxes,
  readCodeComponent
} from '@open-pencil/scene-graph/code-components'

import {
  drawStaleCodeInstances,
  onProjectChanged,
  type DrawStaleOptions
} from '@/app/code/components/instances'
import { opensDocument } from '@/app/editor/preparation/opened'
import type { EditorPreparation, EditorPreparationHandle } from '@/app/editor/preparation/types'
import { toast } from '@/app/shell/ui'

/** How long a project's changes rest before its components are drawn again. */
const PROJECT_REDRAW_DELAY_MS = 200

/** Draws the code instances a page needs before it is shown. */
export interface CodeInstanceDrawing {
  /**
   * Draws the instances of the page `name` not drawn yet within `preparation`, so the page is
   * shown with them. A document just put in, as `current` says, has its failed components tried
   * again.
   */
  drawBeforePresentation(
    preparation: Pick<EditorPreparationHandle, 'update'>,
    current: EditorPreparation | null,
    name: string | undefined
  ): Promise<void>
}

/**
 * Keeps a document's code instances drawn in `editor`. One made where components cannot render,
 * as the CLI makes it, is drawn before its page is shown. One whose slot content an edit
 * changed is drawn again within that edit's undo step. A component that fails to render says why
 * once, and is tried again when what it renders from changes. A project's components are drawn
 * again when its files change.
 */
export function keepCodeInstancesDrawn(editor: Editor): CodeInstanceDrawing {
  /** What each instance whose component failed had then, so the same render is not retried. */
  const failed = new Map<string, string>()
  const state = (id: string): string | undefined => {
    const node = editor.graph.getNode(id)
    const component = node && readCodeComponent(node)
    return component ? codeComponentKey(component, codeSlotBoxes(editor.graph, id)) : undefined
  }
  const draw = async (how: Pick<DrawStaleOptions, 'joinStep' | 'project' | 'opening'> = {}) => {
    const failures = await drawStaleCodeInstances(editor, {
      ...how,
      skip: (instance) => failed.has(instance.id) && failed.get(instance.id) === state(instance.id)
    })
    for (const failure of failures) {
      const key = state(failure.id)
      if (key) failed.set(failure.id, key)
      toast.error(failure.message)
    }
  }
  editor.onEditorEvent('history:changed', (change, step) => {
    if (change === 'record' && step) void draw({ joinStep: step })
  })
  // A project's files change in bursts, as a save touches several: one redraw follows them.
  const drawProject = useDebounceFn(() => {
    failed.clear()
    return draw({ project: true })
  }, PROJECT_REDRAW_DELAY_MS)
  onProjectChanged(() => void drawProject())
  return {
    async drawBeforePresentation(preparation, current, name) {
      if (current && opensDocument(current.kind)) failed.clear()
      if (staleCodeInstances(editor.graph).length === 0) return
      preparation.update({ phase: 'drawing-components', detail: name ?? null })
      await draw({ opening: true })
    }
  }
}
