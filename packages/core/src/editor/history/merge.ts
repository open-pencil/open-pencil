import { isEqual, uniq } from 'es-toolkit'

import { mergeFieldChanges } from './diff'
import type { DocumentChange, LayerUpdate } from './document-change'
import { mergeRecordChanges } from './records'

/** Whether a change only rewrites fields and records, creating, deleting, and moving nothing. */
function rewritesOnly(change: DocumentChange): boolean {
  return (
    change.created.length === 0 &&
    change.deleted.length === 0 &&
    change.children.before.length === 0 &&
    change.children.after.length === 0
  )
}

/** Layer updates as one list, leaving out a layer whose fields all came back as they were. */
function mergeLayerUpdates(previous: LayerUpdate[], next: LayerUpdate[]): LayerUpdate[] {
  const merged = new Map(previous.map((update) => [update.id, update]))
  for (const update of next) {
    const earlier = merged.get(update.id)
    merged.set(
      update.id,
      earlier
        ? {
            id: update.id,
            fields: mergeFieldChanges(earlier.fields, update.fields),
            source: mergeFieldChanges(earlier.source, update.source),
            fig: mergeFieldChanges(earlier.fig, update.fig)
          }
        : update
    )
  }
  return [...merged.values()].filter((update) => update.fields || update.source || update.fig)
}

/** Whether a document change leaves the document as it found it. */
export function isEmptyDocumentChange(change: DocumentChange): boolean {
  return (
    rewritesOnly(change) &&
    change.updated.length === 0 &&
    change.variables.length === 0 &&
    change.collections.length === 0 &&
    change.settings === null &&
    (change.collectionOrder === null ||
      isEqual(change.collectionOrder.before, change.collectionOrder.after))
  )
}

/**
 * One change doing what `previous` and then `next` did, when both only rewrite fields and
 * records, as the edits of a coalesced drag do; null when either creates, deletes, or moves
 * layers, whose order between them matters.
 */
export function mergeDocumentChanges(
  previous: DocumentChange,
  next: DocumentChange
): DocumentChange | null {
  if (!rewritesOnly(previous) || !rewritesOnly(next)) return null
  return {
    pageId: previous.pageId,
    pageIds: uniq([...previous.pageIds, ...next.pageIds]),
    created: [],
    deleted: [],
    updated: mergeLayerUpdates(previous.updated, next.updated),
    children: { before: [], after: [] },
    variables: mergeRecordChanges(previous.variables, next.variables),
    collections: mergeRecordChanges(previous.collections, next.collections),
    settings: mergeFieldChanges(previous.settings, next.settings),
    collectionOrder:
      previous.collectionOrder || next.collectionOrder
        ? {
            before: (previous.collectionOrder ?? next.collectionOrder)?.before ?? [],
            after: (next.collectionOrder ?? previous.collectionOrder)?.after ?? []
          }
        : null
  }
}
