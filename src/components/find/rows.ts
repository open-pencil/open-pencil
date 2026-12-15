import type { TextMatch } from '@open-pencil/core'
import type { SceneGraph } from '@open-pencil/scene-graph'

/** How much of the text before a match its row shows, so the match itself stays in view. */
const CONTEXT_BEFORE = 24
const CONTEXT_AFTER = 80

export type FindRow =
  | { kind: 'page'; key: string; name: string }
  | { kind: 'match'; key: string; match: TextMatch; index: number }

/** The list's rows: one per match, under its page's name where the whole document is searched. */
export function findRows(
  matches: readonly TextMatch[],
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
    rows.push({ kind: 'match', key: `${match.nodeId}:${match.start}`, match, index })
  }
  return rows
}

/** A match with the text around it, on one line. */
export function matchExcerpt({ text, start, end }: TextMatch) {
  const from = Math.max(0, start - CONTEXT_BEFORE)
  return {
    before: (from > 0 ? '…' : '') + text.slice(from, start),
    matched: text.slice(start, end),
    after: text.slice(end, end + CONTEXT_AFTER)
  }
}
