import { escapeRegExp } from 'es-toolkit/string'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

export interface TextSearchOptions {
  matchCase: boolean
  /** Match only where the characters on either side are not letters, digits, or `_`. */
  wholeWord: boolean
}

/** The groups Find sorts layers into, as Figma's type filter lists them. */
export const FIND_LAYER_KINDS = [
  'text',
  'frame',
  'component',
  'instance',
  'image',
  'shape',
  'other'
] as const
export type FindLayerKind = (typeof FIND_LAYER_KINDS)[number]

/** One place the query is found: in a text layer's characters, or in a layer's name. */
export interface FindMatch {
  nodeId: string
  pageId: string
  kind: FindLayerKind
  field: 'text' | 'name'
  start: number
  end: number
  /** The whole text or name when it was searched, which tells a match that has gone stale. */
  text: string
}

const KIND_OF_TYPE: Partial<Record<SceneNode['type'], FindLayerKind>> = {
  FRAME: 'frame',
  GROUP: 'frame',
  COMPONENT: 'component',
  COMPONENT_SET: 'component',
  INSTANCE: 'instance',
  RECTANGLE: 'shape',
  ROUNDED_RECTANGLE: 'shape',
  ELLIPSE: 'shape',
  LINE: 'shape',
  STAR: 'shape',
  POLYGON: 'shape',
  VECTOR: 'shape',
  BOOLEAN_OPERATION: 'shape'
}

/** A layer's group; one filled with an image is an image whatever its type, as in Figma. */
function layerKind(node: SceneNode): FindLayerKind {
  if (node.type === 'TEXT') return 'text'
  if (node.fills.some((fill) => fill.type === 'IMAGE' && fill.visible)) return 'image'
  return KIND_OF_TYPE[node.type] ?? 'other'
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

/**
 * The matches of `pattern` on a page's visible layers, in document order: each place a text holds
 * it, and, with `names`, each layer whose name does. A text found by its characters is not listed
 * again for its name, which usually repeats them.
 */
export function findOnPage(
  graph: SceneGraph,
  pageId: string,
  pattern: RegExp,
  { names }: { names: boolean }
): FindMatch[] {
  const matches: FindMatch[] = []
  const add = (
    node: SceneNode,
    field: FindMatch['field'],
    text: string,
    found: RegExpExecArray
  ) => {
    const { index } = found
    const kind = layerKind(node)
    matches.push({
      nodeId: node.id,
      pageId,
      kind,
      field,
      start: index,
      end: index + found[0].length,
      text
    })
  }
  const visit = (nodeId: string) => {
    const node = graph.getNode(nodeId)
    if (!node?.visible || node.internalOnly) return
    const before = matches.length
    if (node.type === 'TEXT') {
      for (const found of node.text.matchAll(pattern)) add(node, 'text', node.text, found)
    }
    if (names && nodeId !== pageId && matches.length === before) {
      const first = node.name.matchAll(pattern).next()
      if (!first.done) add(node, 'name', node.name, first.value)
    }
    for (const childId of node.childIds) visit(childId)
  }
  visit(pageId)
  return matches
}
