import { noop } from 'es-toolkit'

import type { SceneGraph } from '@open-pencil/scene-graph'
import type { UndoManager } from '@open-pencil/scene-graph/undo'

/** What the rule below reads of the history, and the one thing it does to it. */
export type RenamedHistory = Pick<UndoManager, 'isRecording' | 'isReplaying' | 'clear'>

/**
 * Clears the history when layers take new ids that its steps cannot follow: with no edit
 * recording them, or while edits are paused, as for a collaborator's change or for another edit
 * made while one waits on a font. Steps name layers by id, so undoing one afterwards would remove
 * or put back whichever layer holds an id by then. An edit that lost track of its layers while it
 * waited records no step either, and clears the history itself if it renamed any (`recordEdit`).
 */
export function clearHistoryOnUnrecordedRenames(
  graph: SceneGraph,
  history: RenamedHistory
): () => void {
  let paused = false
  return graph.observeNodeChanges({
    before: noop,
    created: noop,
    pause: () => {
      paused = true
    },
    resume: () => {
      paused = false
    },
    renamed: () => {
      if (history.isReplaying) return
      if (paused || !history.isRecording) history.clear()
    }
  })
}
