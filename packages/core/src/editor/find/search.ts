import { escapeRegExp } from 'es-toolkit/string'

import type { SceneGraph } from '@open-pencil/scene-graph'

export interface TextSearchOptions {
  matchCase: boolean
  /** Match only where the characters on either side are not letters, digits, or `_`. */
  wholeWord: boolean
}

/** One place a text layer holds the query; a layer holding it twice has two. */
export interface TextMatch {
  nodeId: string
  pageId: string
  start: number
  end: number
  /** The layer's whole text when it was searched, which tells a match that has gone stale. */
  text: string
}

const WORD_CHARACTER = String.raw`[\p{L}\p{M}\p{N}_]`

/** What finds `query`, taken as literal text and never as a pattern; null for an empty query. */
export function textSearchPattern(query: string, options: TextSearchOptions): RegExp | null {
  if (!query) return null
  const literal = escapeRegExp(query)
  const source = options.wholeWord
    ? `(?<!${WORD_CHARACTER})${literal}(?!${WORD_CHARACTER})`
    : literal
  return new RegExp(source, options.matchCase ? 'gu' : 'giu')
}

/** The matches of `pattern` in a page's visible text layers, in document order. */
export function findTextOnPage(graph: SceneGraph, pageId: string, pattern: RegExp): TextMatch[] {
  const matches: TextMatch[] = []
  const visit = (nodeId: string) => {
    const node = graph.getNode(nodeId)
    if (!node?.visible || node.internalOnly) return
    if (node.type === 'TEXT') {
      const { text } = node
      for (const match of text.matchAll(pattern)) {
        matches.push({
          nodeId,
          pageId,
          start: match.index,
          end: match.index + match[0].length,
          text
        })
      }
    }
    for (const childId of node.childIds) visit(childId)
  }
  visit(pageId)
  return matches
}
