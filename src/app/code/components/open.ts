import { useDebounceFn } from '@vueuse/core'
import { watch } from 'vue'

import type { Editor } from '@open-pencil/core'
import { staleCodeInstances } from '@open-pencil/core/code-components'
import { codeInstanceKey } from '@open-pencil/scene-graph/code-components'
import { anySignal } from '@open-pencil/std/timing'

import { codeComponentsDevServer } from '@/app/code/components/dev-server'
import {
  drawStaleCodeInstances,
  followProject,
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
   * Draws the instances of the page `pageId` not drawn yet within `preparation`, so the page is
   * shown with them; another page's are drawn when it is shown. A document just put in, as
   * `current` says, has its failed components tried again.
   */
  drawBeforePresentation(
    preparation: Pick<EditorPreparationHandle, 'update' | 'signal'>,
    current: EditorPreparation | null,
    pageId: string
  ): Promise<void>
  /** Stops following the project and the document; a redraw waiting to start is dropped. */
  dispose(): void
}

/**
 * Keeps a document's code instances drawn in `editor`. One made where components cannot render,
 * as the CLI makes it, is drawn before its page is shown. One whose slot content an edit
 * changed is drawn again within that edit's undo step. A component that fails to render says why
 * once, and is tried again when what it renders from changes. A project's components are drawn
 * again when its files change, or when the settings name another dev server.
 */
export function keepCodeInstancesDrawn(editor: Editor): CodeInstanceDrawing {
  /** What each instance whose component failed had then, so the same render is not retried. */
  const failed = new Map<string, string>()
  const state = (id: string): string | undefined => {
    const node = editor.graph.getNode(id)
    return node && codeInstanceKey(editor.graph, node)
  }
  /** Ends with the editor, so a redraw waiting its turn or rendering then changes nothing. */
  const lifetime = new AbortController()
  const ended = () => lifetime.signal.aborted
  /** Counts the project's changes, so a draw from before one reports nothing it failed at. */
  let projectVersion = 0
  const draw = async (how: Omit<DrawStaleOptions, 'skip'> = {}) => {
    if (ended()) return
    const version = projectVersion
    const failures = await drawStaleCodeInstances(editor, {
      ...how,
      signal: anySignal([lifetime.signal, how.signal]),
      skip: (instance) => failed.has(instance.id) && failed.get(instance.id) === state(instance.id)
    })
    // The project has changed since: what failed may render now, and is tried again.
    if (ended() || version !== projectVersion) return
    for (const failure of failures) {
      failed.set(failure.id, failure.key)
      toast.error(failure.message)
    }
  }
  // Redo brings back slot content an edit resized, whose redraw undo may have dropped.
  const stopHistory = editor.onEditorEvent('history:changed', (change, step) => {
    if ((change === 'record' || change === 'redo') && step) void draw({ joinStep: step })
  })
  // A project's files change in bursts, as a save touches several: one redraw follows them.
  const drawProject = useDebounceFn(() => {
    projectVersion += 1
    failed.clear()
    return draw({ project: true })
  }, PROJECT_REDRAW_DELAY_MS)
  const stopProject = onProjectChanged(() => void drawProject())
  // Another server may render the same modules otherwise, which nothing in the document says.
  /** Whether the project has been asked, and so tells of its changes. */
  let following = false
  const follow = async () => {
    if (following || ended()) return
    following = await followProject(editor.graph)
  }
  const stopServer = watch(codeComponentsDevServer, () => {
    following = false
    void drawProject()
  })
  return {
    async drawBeforePresentation(preparation, current, pageId) {
      if (current && opensDocument(current.kind)) failed.clear()
      const graph = editor.graph
      // Not awaited: a page shows as drawn whether or not its project's server is there.
      void follow()
      if (!staleCodeInstances(graph).some((node) => graph.pageOf(node.id) === pageId)) return
      preparation.update({
        phase: 'drawing-components',
        detail: graph.getNode(pageId)?.name ?? null
      })
      await draw({ opening: true, signal: preparation.signal, pageId })
    },
    dispose() {
      lifetime.abort()
      stopHistory()
      stopProject()
      stopServer()
    }
  }
}
