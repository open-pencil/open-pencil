import { compact, isEqual } from 'es-toolkit'
import { pick } from 'es-toolkit/object'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import type { REPARENTED_SHAPE_FIELDS } from '@open-pencil/scene-graph/fields'
import { fitEnclosingGroups, fitPlacedBooleans } from '@open-pencil/scene-graph/group-bounds'
import { parseInstanceLayerId } from '@open-pencil/scene-graph/instances'
import type { Rect, Vector } from '@open-pencil/scene-graph/primitives'
import type { ResizeSnapshot } from '@open-pencil/scene-graph/resize'

import { textAutoResizeChanges } from '#core/layout/text/auto-resize'

import { assertNodeEditable } from './capabilities'
import { type DocumentChange } from './history/document-change'
import {
  recordEdit as recordEditIn,
  recordFieldEdits,
  recordLayerStates,
  recordEditAsync as recordEditAsyncIn,
  type AsyncRecordEditOptions,
  type RecordMadeEditOptions,
  type RecordEditOptions
} from './history/edit'
import { pushPositionUndo } from './history/position'
import {
  keepOthersLayers,
  restoreDocumentChange as applyDocumentChangeToEditor
} from './history/restore'
import {
  restorePageFromSnapshot as restorePageSnapshot,
  snapshotPage as createPageSnapshot,
  type PageSnapshot
} from './history/snapshot/page'
import type { EditorUndoEntry } from './history/step'
import type { EditorContext } from './types'

/**
 * A layer's place for a move: position, parent, and slot among the parent's children, with the
 * turn and size it had when the move may put it under another parent.
 */
export type MovePlace = {
  x: number
  y: number
  parentId: string
  index?: number
  shape?: Partial<Pick<SceneNode, (typeof REPARENTED_SHAPE_FIELDS)[number]>>
}

type ResizeOriginal = Rect &
  Partial<
    Pick<
      SceneNode,
      | 'vectorNetwork'
      | 'keyframeTracks'
      | 'fillGeometry'
      | 'strokeGeometry'
      | 'derivedTextGlyphs'
      | 'strokes'
      | 'textPathData'
      | 'textPathBox'
    >
  >

/** Layers a copied instance gets from its component come with the copy, even ones added since. */
function cameWithCopies(id: string, duplicatedIds: ReadonlySet<string>): boolean {
  const owner = parseInstanceLayerId(id)?.owner
  return duplicatedIds.has(id) || (owner !== undefined && duplicatedIds.has(owner))
}

/**
 * Records root subtrees that were just created: redo re-creates any that are missing and selects
 * them, undo deletes them and restores the previous selection.
 */
function collectSubtreeIds(
  graph: SceneGraph,
  id: string,
  into: Set<string>,
  duplicatedIds?: ReadonlySet<string>
) {
  const node = graph.getNode(id)
  if (!node || into.has(id) || (duplicatedIds && !cameWithCopies(id, duplicatedIds))) return
  into.add(id)
  for (const childId of node.childIds) collectSubtreeIds(graph, childId, into, duplicatedIds)
}

/**
 * Deletes the copies of a drag that ended without a step, and keeps the layers undo would. It
 * works on the graph, as a gesture also ends when its document turns read-only. The groups the
 * kept layers went to fit them. Returns the parents to lay out again.
 */
export function discardDuplicates(
  graph: SceneGraph,
  rootIds: readonly string[],
  duplicatedIds?: ReadonlySet<string>
): ReadonlySet<string> {
  const removed = new Set<string>()
  for (const id of rootIds) collectSubtreeIds(graph, id, removed, duplicatedIds)
  const holderIds = keepOthersLayers(graph, removed)
  for (const id of rootIds.toReversed()) graph.deleteNode(id)
  const fittedIds = fitEnclosingGroups(graph, holderIds)?.before.keys() ?? []
  const aroundFitted = compact([...fittedIds].map((id) => graph.getNode(id)?.parentId))
  return new Set([...holderIds, ...aroundFitted])
}

export function pushCreatedSubtreesUndo(
  ctx: EditorContext,
  label: string,
  rootIds: string[],
  previousSelection: Set<string>,
  placed?: ReadonlySet<string>,
  duplicatedIds?: ReadonlySet<string>,
  canvasRootId?: string,
  options?: Pick<RecordMadeEditOptions, 'ownStep' | 'pageId'>
) {
  const created = new Set<string>()
  const parents = new Map<string, SceneNode>()
  for (const id of rootIds) {
    collectSubtreeIds(ctx.graph, id, created, duplicatedIds)
    const parentId = ctx.graph.getNode(id)?.parentId
    const parent = parentId ? (parents.get(parentId) ?? ctx.graph.getNode(parentId)) : undefined
    if (!parent) continue
    // Before the layers were made, their parents did not list them.
    parents.set(parent.id, { ...parent, childIds: parent.childIds.filter((child) => child !== id) })
  }
  recordLayerStates(
    ctx,
    {
      ...options,
      label,
      selection: {
        before: [...previousSelection],
        after: [...rootIds],
        ...(canvasRootId ? { canvasRootId } : {})
      }
    },
    parents,
    created,
    placed
  )
}

export function createUndoActions(ctx: EditorContext) {
  function commitMove(originals: Map<string, Vector>) {
    for (const id of originals.keys()) assertNodeEditable(ctx.graph, id)
    pushPositionUndo(ctx, 'Move', originals)
  }

  /**
   * Records a move that may change parents. Undo and redo put each layer back in its parent at
   * the slot it had, lowest slot first, so siblings keep their order.
   */
  function commitMoveWithReparent(originals: Map<string, MovePlace>) {
    for (const id of originals.keys()) assertNodeEditable(ctx.graph, id)
    const previous = new Map<string, SceneNode>()
    for (const [id, place] of originals) {
      const node = ctx.graph.getNode(id)
      if (!node) continue
      const { x, y, parentId, shape } = place
      previous.set(id, { ...node, ...shape, x, y, parentId })
    }
    // Each parent's children as they were: the moved layers out, then back in at the slots they
    // had, lowest slot first, so siblings keep their order.
    const parentIds = new Set(
      [...originals].flatMap(([id, place]) => {
        const current = ctx.graph.getNode(id)?.parentId
        return current ? [place.parentId, current] : [place.parentId]
      })
    )
    for (const parentId of parentIds) {
      const parent = ctx.graph.getNode(parentId)
      if (!parent) continue
      const childIds = parent.childIds.filter((id) => !originals.has(id))
      const returning = [...originals]
        .filter(([, place]) => place.parentId === parent.id)
        .sort(([, a], [, b]) => (a.index ?? 0) - (b.index ?? 0))
      for (const [id, place] of returning) {
        const index = place.index !== undefined && place.index >= 0 ? place.index : childIds.length
        childIds.splice(Math.min(index, childIds.length), 0, id)
      }
      previous.set(parent.id, { ...parent, childIds })
    }
    recordLayerStates(ctx, { label: 'Move' }, previous)
  }

  function commitDuplicateMove(
    rootIds: string[],
    previousSelection: Set<string>,
    duplicatedIds?: ReadonlySet<string>
  ) {
    const placed = new Set(rootIds)
    pushCreatedSubtreesUndo(ctx, 'Duplicate', rootIds, previousSelection, placed, duplicatedIds)
  }

  function commitResize(nodeId: string, original: ResizeOriginal) {
    assertNodeEditable(ctx.graph, nodeId)
    const node = ctx.graph.getNode(nodeId)
    if (!node) return
    // A geometric edit keeps the raw Figma payload (see commitResizePreview): only the fields
    // the resize changed are recorded, never source metadata.
    recordFieldEdits(ctx, { label: 'Resize' }, [{ id: nodeId, before: original }])
  }

  function commitGroupResize(
    nodeId: string,
    origRect: Rect,
    origChildren: Map<string, ResizeSnapshot>
  ) {
    assertNodeEditable(ctx.graph, nodeId)
    for (const childId of origChildren.keys()) assertNodeEditable(ctx.graph, childId)
    const node = ctx.graph.getNode(nodeId)
    if (!node) return
    const fit = fitPlacedBooleans(ctx.graph, origChildren)
    const fittedAround = [...(fit?.before ?? [])].filter(
      ([id]) => id !== nodeId && !origChildren.has(id)
    )
    recordFieldEdits(ctx, { label: 'Resize' }, [
      { id: nodeId, before: origRect },
      ...[...origChildren, ...fittedAround].map(([id, before]) => ({ id, before }))
    ])
  }

  function commitNodeUpdate(nodeId: string, previous: Partial<SceneNode>, label = 'Update') {
    assertNodeEditable(ctx.graph, nodeId)
    const node = ctx.graph.getNode(nodeId)
    if (!node) return
    const restoredPrevious = { ...previous, ...textAutoResizeChanges(ctx.graph, node, previous) }
    const current = pick(
      node,
      Object.keys(restoredPrevious) as (keyof SceneNode)[]
    ) as Partial<SceneNode>
    if (isEqual(current, restoredPrevious)) return
    recordFieldEdits(ctx, { label }, [{ id: nodeId, before: restoredPrevious }])
  }

  function undoAction(validateEnteredContainer: () => void) {
    ctx.undo.undo()
    validateEnteredContainer()
    ctx.requestRender()
  }

  function redoAction(validateEnteredContainer: () => void) {
    ctx.undo.redo()
    validateEnteredContainer()
    ctx.requestRender()
  }

  function snapshotPage(pageId = ctx.state.currentPageId): PageSnapshot {
    return createPageSnapshot(ctx.graph, pageId)
  }

  function restorePageFromSnapshot(snapshot: PageSnapshot) {
    restorePageSnapshot(ctx, snapshot)
  }

  function restoreDocumentChange(change: DocumentChange, side: 'before' | 'after') {
    applyDocumentChangeToEditor(ctx, change, side)
  }

  /** Runs a synchronous edit as one undo step of what it changed in the document. */
  function recordEdit<T>(options: RecordEditOptions, run: () => T): T {
    return recordEditIn(ctx, options, run)
  }

  /** Runs an edit that awaits before it finishes as one undo step, open until it ends. */
  function recordEditAsync<T>(options: AsyncRecordEditOptions, run: () => Promise<T>): Promise<T> {
    return recordEditAsyncIn(ctx, options, run)
  }

  function pushUndoEntry(entry: EditorUndoEntry) {
    ctx.undo.push(entry)
  }

  /** Records an agent's edit as its own step, even while the user is in the middle of one. */
  function pushUndoStep(entry: EditorUndoEntry) {
    ctx.undo.pushStep(entry)
  }

  return {
    commitMove,
    commitMoveWithReparent,
    commitDuplicateMove,
    commitResize,
    commitGroupResize,
    commitNodeUpdate,
    undoAction,
    redoAction,
    snapshotPage,
    restorePageFromSnapshot,
    recordEdit,
    recordEditAsync,
    restoreDocumentChange,
    pushUndoEntry,
    pushUndoStep
  }
}
