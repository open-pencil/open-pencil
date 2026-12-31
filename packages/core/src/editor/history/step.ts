import { isEqual } from 'es-toolkit'

import type { UndoEntry, UndoManager, UndoSide, UndoStep } from '@open-pencil/scene-graph/undo'

import type { EditorContext, EditorState, Tool } from '#core/editor/types'
import type { ShownHandles } from '#core/vector/handle-selection'

import { replayAtomicChange } from './atomic-layout'
import { isEmptyDocumentChange, type DocumentChange, type SelectionChange } from './document-change'
import { mergeDocumentChanges } from './merge'
import { restoreDocumentChange } from './restore'
import { retainedSize } from './size'

/** What one edit did to the document, and what undo and redo select. */
export interface DocumentUndoChange {
  kind: 'document'
  change: DocumentChange
  selection: SelectionChange
  /**
   * What undo and redo lay out: the pages the change touched, by default, or only the layers it
   * changed, as an atomic agent edit does (`history/atomic-tool.ts`).
   */
  layout?: 'changed'
}

/**
 * Opening or leaving vector edit mode on a path, which Figma's history records: undo past a
 * session's first change leaves it, and undo after leaving opens the path again.
 */
export interface PathSessionUndoChange {
  kind: 'path-session'
  nodeId: string
  /** True for the step that opened the session, false for the one that left it. */
  opens: boolean
  /** Which points the session showed handles on, when not the default. */
  showHandles?: ShownHandles
}

/**
 * The pen's path in progress on each side of a point placed or of the path ending, as Figma keeps
 * each point as a step: it lives in the editor, not the document, until the path ends. `tool` is
 * the tool redo leaves after a step that ended the path.
 */
export interface PenPathUndoChange {
  kind: 'pen-path'
  before: EditorState['penState']
  after: EditorState['penState']
  tool?: Tool
}

/**
 * The line reach of fixed-size texts a Scale edit changed, placed on one side only, once that
 * side's fields are back and laid out: measured in the text's fonts when they can be, else the
 * reach recorded for that side, or, when someone changed it since, the current reach rescaled.
 * It stays out of the document change, so a reach someone else set is rescaled, not overwritten.
 */
export interface TextReachUndoChange {
  kind: 'text-reach'
  side: UndoSide
  scale: number
  reaches: { id: string; before: number | null; after: number | null }[]
}

/**
 * What a deck edit leaves on screen, applied on one side only, after the layers it changed are
 * back: on undo, a step records it first, and on redo last. `stage` puts that slide on the stage,
 * or with null shows the whole deck, as Slide or Grid view was when the edit was made; `refit`
 * fills the stage again when the slide on it is one the edit resized.
 */
export interface SlideViewUndoChange {
  kind: 'slide-view'
  side: UndoSide
  /** The deck's page: the view follows only while it is the one on screen. */
  pageId: string
  stage?: string | null
  refit?: string[]
}

/**
 * Every kind of change an undo step holds. Each is plain data that `structuredClone` copies and
 * no closure, live layer, or graph is held by, so a history can be stored and replayed into a
 * document rebuilt from a copy. Only the editor replays them, as it owns the document and view.
 */
export type UndoChange =
  | DocumentUndoChange
  | PathSessionUndoChange
  | PenPathUndoChange
  | SlideViewUndoChange
  | TextReachUndoChange

export type EditorUndoEntry = UndoEntry<UndoChange>
/** A step in the editor's history, with the id it was given when recorded. */
export type EditorUndoStep = UndoStep<UndoChange>
export type EditorUndoManager = UndoManager<UndoChange>

type ReplayedKind = Exclude<UndoChange['kind'], 'document'>
export type UndoChangeHandler<K extends ReplayedKind> = (
  change: Extract<UndoChange, { kind: K }>,
  side: UndoSide
) => void
type UndoChangeHandlers = { [K in ReplayedKind]?: UndoChangeHandler<K> }

/**
 * Replays changes into the editor. A document change restores layers itself; the other kinds
 * belong to the module whose view state they record, which registers how it replays them.
 */
export function createUndoReplay(getContext: () => EditorContext) {
  const handlers: UndoChangeHandlers = {}

  function handle<K extends ReplayedKind>(kind: K, handler: UndoChangeHandler<K>): () => void {
    // Each kind has one owner; a second editor module registering it is a wiring mistake.
    if (handlers[kind]) throw new Error(`Undo changes of kind "${kind}" already have a handler`)
    Object.assign(handlers, { [kind]: handler })
    return () => {
      Reflect.deleteProperty(handlers, kind)
    }
  }

  function apply(change: UndoChange, side: UndoSide): void {
    switch (change.kind) {
      case 'document':
        if (change.layout === 'changed') replayAtomicChange(getContext(), change.change, side)
        else restoreDocumentChange(getContext(), change.change, side, change.selection)
        return
      case 'path-session':
        handlers['path-session']?.(change, side)
        return
      case 'pen-path':
        handlers['pen-path']?.(change, side)
        return
      case 'slide-view':
        handlers['slide-view']?.(change, side)
        return
      case 'text-reach':
        handlers['text-reach']?.(change, side)
    }
  }

  return { apply, handle }
}

/**
 * One change doing what `previous` and then `next` did, where both are document changes that
 * only rewrite fields and records, as a coalesced drag's are; null otherwise, so they stay apart.
 */
export function mergeUndoChanges(previous: UndoChange, next: UndoChange): UndoChange | null {
  if (previous.kind !== 'document' || next.kind !== 'document') return null
  if (previous.layout !== next.layout) return null
  const selection = mergeSelections(previous.selection, next.selection)
  if (!selection) return null
  const change = mergeDocumentChanges(previous.change, next.change)
  return change && { ...next, change, selection }
}

/**
 * Whether a change leaves the document and selection as it found them, as a run of nudges that
 * came back does once merged.
 */
export function isEmptyUndoChange(change: UndoChange): boolean {
  if (change.kind !== 'document') return false
  const { selection } = change
  if (typeof selection !== 'string' && !isEqual(selection.before, selection.after)) return false
  return isEmptyDocumentChange(change.change)
}

/**
 * How the editor's history joins a run's changes, tells which of them change nothing, and how much
 * memory each keeps.
 */
export const undoChangeRules = {
  merge: mergeUndoChanges,
  isEmpty: isEmptyUndoChange,
  sizeOf: retainedSize
}

function mergeSelections(previous: SelectionChange, next: SelectionChange): SelectionChange | null {
  if (typeof previous === 'string' || typeof next === 'string') {
    return previous === next ? previous : null
  }
  return { before: previous.before, after: next.after }
}

/** A step of one document change. */
export function documentStep(
  label: string,
  change: DocumentChange,
  selection: SelectionChange,
  coalesceKey?: string
): EditorUndoEntry {
  return {
    label,
    changes: [{ kind: 'document', change, selection }],
    ...(coalesceKey ? { coalesceKey } : {})
  }
}
