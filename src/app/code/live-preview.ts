import { renderRoots } from '@open-pencil/core/design-jsx'
import { computeAllLayouts } from '@open-pencil/core/layout'
import { reconcileRenderedLayers, type TreeNode } from '@open-pencil/design-jsx'
import { Fragment } from '@open-pencil/design-jsx/jsx-runtime'
import type { SceneNode } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { errorMessage } from '@open-pencil/std/errors'
import { compareCodeUnits } from '@open-pencil/std/strings'
import { messageStores } from '@open-pencil/vue/i18n'

import { convertDesignJSXRoots } from '@/app/code/sandbox/convert'
import { evaluateDesignJSX } from '@/app/code/sandbox/evaluate'
import type { EditorStore } from '@/app/editor/active-store'

/** A layer rendered from an element written on `line`, with the element's runtime type. */
export type DesignJSXLayerLine = { line: number; type: string; nodeId: string }

export type ApplyDesignJSXResult =
  | { ok: true; nodeIds: string[]; layers: DesignJSXLayerLine[] }
  | { ok: false; error: string }
export type DesignJSXEditSession = {
  /** The layers the code describes; previews update them in place. */
  rootIds: string[]
  targetParentId: string
  targetIndex: number
  origins: Vector[]
  fallbackOrigin: Vector
  /** The page before the edit, which Reset brings back. */
  originalSnapshot: ReturnType<EditorStore['snapshotPage']>
  originalSelectionIds: string[]
  /** Previews of one edit coalesce into a single undo step. */
  undoKey: string
}

let sessionCount = 0

function lockedSelectionError(store: EditorStore, ids: string[]): string | null {
  const locked = ids.some((id) => {
    const node = store.graph.getNode(id)
    if (node?.locked) return true
    return [...store.graph.getAllNodes()].some(
      (candidate) => candidate.locked && store.graph.isDescendant(candidate.id, id)
    )
  })
  return locked ? messageStores.code.get().unlockToEdit : null
}

export function createDesignJSXEditSession(
  store: EditorStore
): { ok: true; session: DesignJSXEditSession } | { ok: false; error: string } {
  const selected = [...store.state.selectedIds]
    .map((id) => store.graph.getNode(id))
    .filter((node) => node !== undefined)
    .sort((left, right) => {
      if (left.parentId !== right.parentId) return compareCodeUnits(left.id, right.id)
      const parent = left.parentId ? store.graph.getNode(left.parentId) : undefined
      return (parent?.childIds.indexOf(left.id) ?? 0) - (parent?.childIds.indexOf(right.id) ?? 0)
    })
  const lockedError = lockedSelectionError(
    store,
    selected.map(({ id }) => id)
  )
  if (lockedError) return { ok: false, error: lockedError }
  const parentIds = new Set(selected.map(({ parentId }) => parentId ?? store.state.currentPageId))
  if (parentIds.size > 1) {
    return { ok: false, error: messageStores.code.get().sameParentToEdit }
  }
  const first = selected.at(0)
  const targetParentId = first?.parentId ?? store.state.currentPageId
  const targetIndex = first
    ? (store.graph.getNode(targetParentId)?.childIds.indexOf(first.id) ?? -1)
    : -1
  return {
    ok: true,
    session: {
      rootIds: selected.map(({ id }) => id),
      targetParentId,
      targetIndex,
      origins: selected.map(({ x, y }) => ({ x, y })),
      fallbackOrigin: first ? { x: first.x, y: first.y } : store.viewportCanvasCenter(),
      originalSnapshot: store.snapshotPage(),
      originalSelectionIds: selected.map(({ id }) => id),
      undoKey: `design-jsx-edit:${++sessionCount}`
    }
  }
}

export async function previewDesignJSX(
  store: EditorStore,
  session: DesignJSXEditSession,
  source: string
): Promise<ApplyDesignJSXResult> {
  const evaluated = await evaluateDesignJSX(source)
  if (!evaluated.ok) return evaluated

  let roots: TreeNode[]
  try {
    roots = convertDesignJSXRoots(evaluated.roots, evaluated.lineOffset, evaluated.collections)
  } catch (error) {
    return { ok: false, error: errorMessage(error) }
  }

  const selectionBefore = [...store.state.selectedIds]
  try {
    const layers: DesignJSXLayerLine[] = []
    const onNode = (tree: TreeNode, node: { id: string }) => {
      if (tree.source) layers.push({ line: tree.source.line, type: tree.type, nodeId: node.id })
    }
    const positions = roots.map((root, index) => {
      const origin = session.origins.at(index) ?? {
        x: session.fallbackOrigin.x + index * 24,
        y: session.fallbackOrigin.y + index * 24
      }
      // Code that places a root keeps it there; code that does not lands where the layer was.
      return {
        x: 'x' in root.props ? undefined : origin.x,
        y: 'y' in root.props ? undefined : origin.y
      }
    })
    // A preview that fails is rolled back with the selection it found.
    const { rootIds, ids } = await store.recordEditAsync(previewEdit(session), async () => {
      // One render, so roots reach each other: a connector joins a layer another root draws.
      const results = await renderRoots(store.graph, Fragment({ children: roots }), {
        parentId: session.targetParentId,
        positions,
        onNode
      })
      const reconciled = reconcileRenderedLayers(
        store.graph,
        session.rootIds,
        results.map(({ id }) => id),
        results[0]?.keepChildrenIds
      )
      if (session.targetIndex >= 0) {
        for (const [index, id] of reconciled.rootIds.entries()) {
          store.graph.insertChildAt(id, session.targetParentId, session.targetIndex + index)
        }
      }
      computeAllLayouts(store.graph, store.state.currentPageId)
      if (!sameIds(selectionBefore, reconciled.rootIds)) store.select(reconciled.rootIds)
      return reconciled
    })
    session.rootIds = rootIds
    store.requestRender()
    return {
      ok: true,
      nodeIds: rootIds,
      layers: layers.map((layer) => ({ ...layer, nodeId: ids.get(layer.nodeId) ?? layer.nodeId }))
    }
  } catch (error) {
    return { ok: false, error: errorMessage(error) }
  }
}

/**
 * Applies canvas edits made while the code waited to render, which its preview drew over. They
 * came after the code, so they win, and join the edit's undo step. Layers the preview removed
 * are skipped.
 */
export function reapplyCanvasEdits(
  store: EditorStore,
  session: DesignJSXEditSession,
  edits: ReadonlyMap<string, Partial<SceneNode>>
): void {
  const present = [...edits].filter(([id]) => store.graph.getNode(id))
  if (present.length === 0) return
  store.recordEdit(previewEdit(session), () => {
    for (const [id, changes] of present) store.graph.updateNode(id, changes)
    computeAllLayouts(store.graph, store.state.currentPageId)
  })
  store.requestRender()
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index])
}

/**
 * One undo step per edit: consecutive previews of a session coalesce into the first one, and
 * undo and redo select what each side had selected.
 */
function previewEdit(session: DesignJSXEditSession) {
  return {
    label: session.originalSelectionIds.length > 0 ? 'Edit JSX' : 'Insert JSX',
    coalesceKey: session.undoKey,
    selection: 'restore'
  } as const
}

/** Brings back the page from before the edit, as one undo step. */
export function resetDesignJSXPreview(store: EditorStore, session: DesignJSXEditSession): void {
  const { originalSnapshot, originalSelectionIds } = session
  store.recordEdit({ label: 'Reset JSX', selection: 'restore' }, () => {
    store.restorePageFromSnapshot(originalSnapshot)
    store.select(originalSelectionIds)
  })
  session.rootIds = [...originalSelectionIds]
}
