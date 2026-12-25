import { noop } from 'es-toolkit'

import { graphOf } from '#core/figma-api/graph'

import {
  captureDocumentChange,
  isEmptyDocumentChange,
  type DocumentChange
} from './document-change'
import { applyDocumentChange } from './restore'

/** What a script changed since its last `commitUndo`, still recording, and before each earlier one. */
interface UndoRecording {
  finish: () => DocumentChange
  committed: DocumentChange[]
  /** Set when layers the script changed were renamed while it waited, so no step can name them. */
  lost: boolean
}

const LOST =
  'in triggerUndo: layers this script changed were replaced while it waited, so its edits cannot be undone'

const recordings = new WeakMap<object, UndoRecording>()

function record(api: object, pageId: string, committed: DocumentChange[]): void {
  const recording: UndoRecording = {
    committed,
    lost: false,
    finish: captureDocumentChange(graphOf(api), pageId, () => {
      recording.lost = true
    })
  }
  recordings.set(api, recording)
}

/**
 * Records what a script changes through `api`, so its `figma.triggerUndo` can take it back.
 * Recording listens to the document, so call the returned function once the script is done.
 */
export function recordScriptUndo(api: object, pageId: string): () => void {
  record(api, pageId, [])
  let paused = false
  // Committed steps name layers by ID, so a rename made outside the script, which none of them
  // holds, leaves them nothing to undo by, as it does the editor's history.
  const unobserve = graphOf(api).observeNodeChanges({
    before: noop,
    created: noop,
    pause: () => {
      paused = true
    },
    resume: () => {
      paused = false
    },
    renamed: () => {
      const recording = recordings.get(api)
      if (paused && recording && recording.committed.length > 0) recording.lost = true
    }
  })
  return () => {
    unobserve()
    recordings.get(api)?.finish()
    recordings.delete(api)
  }
}

/** Ends the step `triggerUndo` goes back to. Without a recording nothing is undone. */
export function commitScriptUndo(api: object, pageId: string): void {
  const recording = recordings.get(api)
  if (!recording) return
  const change = recording.finish()
  if (recording.lost) recording.committed.length = 0
  else if (!isEmptyDocumentChange(change)) recording.committed.push(change)
  record(api, pageId, recording.committed)
}

/** Takes back what the script changed since its last commit, or else the step committed before. */
export function undoScript(api: object, pageId: string): void {
  const recording = recordings.get(api)
  if (!recording) return
  const change = recording.finish()
  const { committed, lost } = recording
  try {
    if (lost) {
      committed.length = 0
      throw new Error(LOST)
    }
    const step = isEmptyDocumentChange(change) ? committed.pop() : change
    if (step) applyDocumentChange(graphOf(api), step, 'before')
  } finally {
    record(api, pageId, committed)
  }
}
