import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

import { type DocumentChange } from './document-change'
import { replayDocumentChange } from './restore'

/** What replaying an atomic edit needs of the editor. */
export interface AtomicReplayEditor {
  graph: SceneGraph
  runLayoutForNode: (id: string) => void
  requestRender: () => void
}

/**
 * Puts what an atomic edit changed as it was on one side of it, laying out only the layers it
 * changed, as the edit itself did.
 */
export function replayAtomicChange(
  editor: AtomicReplayEditor,
  change: DocumentChange,
  side: 'before' | 'after'
): void {
  replayDocumentChange(editor.graph, change, side)
  layoutAtomicChange(
    editor.graph,
    editor,
    change.variables.length > 0,
    change.updated.map((update) => update.id)
  )
  editor.requestRender()
}

/**
 * Lays out the layers an edit changed, as the editor lays out a user's edit: each changed layer
 * with its subtree and the auto-layout frames around it. Bound values follow variables anywhere,
 * so a variable change lays out every page.
 */
export function layoutAtomicChange(
  graph: SceneGraph,
  editor: Pick<AtomicReplayEditor, 'runLayoutForNode'>,
  allPages: boolean,
  changedIds: Iterable<string>
): void {
  const pages = new Set(allPages ? graph.getPages().map((page) => page.id) : [])
  for (const id of pages) editor.runLayoutForNode(id)
  for (const id of layoutScopes(graph, changedIds)) {
    const page = graph.pageOf(id)
    if (!page || !pages.has(page)) editor.runLayoutForNode(id)
  }
}

/**
 * The layers to lay out for `ids`, each once. A layer in an auto-layout frame is laid out with
 * that frame, and the frame with any auto-layout frame around it, so changed siblings share one
 * layout of their parent rather than each laying it out again. The document node is left out,
 * as laying it out would lay out every page.
 */
function layoutScopes(graph: SceneGraph, ids: Iterable<string>): string[] {
  const inAutoLayout = (node: SceneNode) => {
    const parent = node.parentId ? graph.getNode(node.parentId) : undefined
    return parent !== undefined && parent.layoutMode !== 'NONE'
  }
  const scopes = new Set<string>()
  for (const id of ids) {
    const scope = graph.closest(id, (node) => !inAutoLayout(node))
    if (scope && scope.id !== graph.rootId) scopes.add(scope.id)
  }
  return [...scopes].filter((id) => {
    const parentId = graph.getNode(id)?.parentId
    return !parentId || !graph.closest(parentId, (node) => scopes.has(node.id))
  })
}
