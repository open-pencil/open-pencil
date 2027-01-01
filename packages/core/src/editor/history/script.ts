import { noop } from 'es-toolkit'

import type { SceneNode } from '@open-pencil/scene-graph'

import { graphOf } from '#core/figma-api/graph'

import {
  captureDocumentChange,
  isEmptyDocumentChange,
  type DocumentChange
} from './document-change'
import { renamesTowards } from './renames'
import { applyDocumentChange, refreshReplayedBindings } from './restore'

/** What a script changed since its last `commitUndo`, still recording, and before each earlier one. */
interface UndoRecording {
  finish: () => DocumentChange
  /** Steps still to go back to, after a null where a rename left older ones without layers. */
  committed: (DocumentChange | null)[]
  /** Set when layers changed since the last commit were renamed while the script waited. */
  lost: boolean
}

/**
 * Whether a step names any of `ids`: as a layer it changed, or as one's parent, child, component,
 * or connector end.
 */
function stepNames(step: DocumentChange, ids: ReadonlySet<string>): boolean {
  const named = (id: string | null | undefined) => id != null && ids.has(id)
  const linked = ({ componentId, connectorStart, connectorEnd }: Partial<SceneNode>) =>
    named(componentId) || named(connectorStart?.nodeId) || named(connectorEnd?.nodeId)
  return (
    step.updated.some(
      ({ id, fields }) =>
        named(id) || (fields !== null && (linked(fields.before) || linked(fields.after)))
    ) ||
    [...step.created, ...step.deleted].some(
      (layer) => named(layer.id) || named(layer.parentId) || linked(layer)
    ) ||
    [...step.children.before, ...step.children.after].some(
      ({ id, childIds }) => named(id) || childIds.some(named)
    )
  )
}

const LOST =
  'in triggerUndo: layers this script changed were replaced while it waited, so its edits cannot be undone'

const recordings = new WeakMap<object, UndoRecording>()

function record(api: object, pageId: string, committed: UndoRecording['committed']): void {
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
  // Steps name layers by ID, so a rename made outside the script leaves a committed step that
  // names one, and those before it, nothing to undo by, as it does the editor's history.
  const unobserve = graphOf(api).observeNodeChanges({
    before: noop,
    created: noop,
    pause: () => {
      paused = true
    },
    resume: () => {
      paused = false
    },
    renamed: (renamed) => {
      const committed = recordings.get(api)?.committed
      if (!paused || !committed) return
      const ids = new Set([...renamed].flat())
      const last = committed.findLastIndex((step) => step !== null && stepNames(step, ids))
      if (last !== -1) committed.splice(0, last + 1, null)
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
  if (recording.lost) recording.committed.splice(0, Infinity, null)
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
    if (lost) committed.splice(0, Infinity, null)
    const step = lost || isEmptyDocumentChange(change) ? committed.pop() : change
    if (step === null) throw new Error(LOST)
    if (step) {
      applyDocumentChange(graphOf(api), step, 'before')
      for (const renamed of renamesTowards(step.renames, 'before')) {
        graphOf(api).reportRenames(renamed)
      }
      refreshReplayedBindings(graphOf(api), step)
    }
  } finally {
    record(api, pageId, committed)
  }
}
