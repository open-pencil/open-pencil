import type { FindMatch } from '@open-pencil/core'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

/** How much of the text before a match its row shows, so the match itself stays in view. */
const CONTEXT_BEFORE = 24
/** Past what the widest panel fits on a line, which its row then cuts with an ellipsis. */
const CONTEXT_AFTER = 80

export type FindRow =
  | { kind: 'page'; key: string; name: string }
  | { kind: 'match'; key: string; match: FindMatch; index: number; tall: boolean }

/**
 * The list's rows: one per match, under its page's name where the whole document is searched. A
 * layer found by its name has a second line, which a layer on the page itself leaves out.
 */
export function findRows(
  matches: readonly FindMatch[],
  graph: SceneGraph,
  withPages: boolean
): FindRow[] {
  const rows: FindRow[] = []
  let pageId: string | null = null
  for (const [index, match] of matches.entries()) {
    if (withPages && match.pageId !== pageId) {
      pageId = match.pageId
      rows.push({ kind: 'page', key: pageId, name: graph.getNode(pageId)?.name ?? '' })
    }
    const key = `${match.nodeId}:${match.field}:${match.start}`
    const tall =
      match.field === 'name' &&
      (match.kind === 'text' || graph.getNode(match.nodeId)?.parentId !== match.pageId)
    rows.push({ kind: 'match', key, match, index, tall })
  }
  return rows
}

/** A match with the text around it, on one line. */
export function matchExcerpt({ text, start, end }: FindMatch) {
  const from = Math.max(0, start - CONTEXT_BEFORE)
  return {
    before: (from > 0 ? '…' : '') + text.slice(from, start),
    matched: text.slice(start, end),
    after: text.slice(end, end + CONTEXT_AFTER)
  }
}

/** What stands by a layer found by its name: a text's own words, or the layer that holds it. */
export function besideName(node: SceneNode, graph: SceneGraph): string {
  if (node.type === 'TEXT') return node.text.slice(0, CONTEXT_AFTER)
  return (node.parentId && graph.getNode(node.parentId)?.name) || ''
}
