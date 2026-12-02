import * as Y from 'yjs'

import type { SceneNode } from '@open-pencil/scene-graph'
import { readSpecBlock, withSpecBlock } from '@open-pencil/scene-graph/specs'

import type { YFields } from './records'

/**
 * The field of a spec block's layer that holds the block's Markdown as a `Y.Text`, so peers typing
 * into one block at once both keep their characters. The block's record in plugin data travels
 * without it, as the rest of the layer's fields do.
 */
export const SPEC_SOURCE_FIELD = 'specSource'

type Fields = Pick<SceneNode, 'pluginData'>

/** The layer's plugin data with its spec block's Markdown left for `SPEC_SOURCE_FIELD`. */
export function withoutSpecSource(node: Fields): Fields['pluginData'] {
  const block = readSpecBlock(node)
  return block ? withSpecBlock(node, { ...block, source: '' }) : node.pluginData
}

/** Plugin data read from a room with its spec block's Markdown from `SPEC_SOURCE_FIELD`. */
export function withSpecSource(node: Fields, source: string): Fields['pluginData'] {
  const block = readSpecBlock(node)
  return block ? withSpecBlock(node, { ...block, source }) : node.pluginData
}

/**
 * Turns `text` into `value` as the one stretch that changed, its characters between the start and
 * end they share deleted and the new ones inserted, so a peer's concurrent edit elsewhere in the
 * text stays.
 */
export function writeText(text: Y.Text, value: string): void {
  const current = text.toJSON()
  if (current === value) return
  let start = 0
  const shortest = Math.min(current.length, value.length)
  while (start < shortest && current[start] === value[start]) start++
  let end = 0
  while (
    end < shortest - start &&
    current[current.length - 1 - end] === value[value.length - 1 - end]
  )
    end++
  const removed = current.length - start - end
  if (removed > 0) text.delete(start, removed)
  const inserted = value.slice(start, value.length - end)
  if (inserted) text.insert(start, inserted)
}

/** Writes a spec block's Markdown into its layer's `Y.Text`, or removes it from any other layer. */
export function writeSpecSource(ynode: YFields, node: Fields): void {
  const source = readSpecBlock(node)?.source
  if (source === undefined) {
    if (ynode.has(SPEC_SOURCE_FIELD)) ynode.delete(SPEC_SOURCE_FIELD)
    return
  }
  let text = ynode.get(SPEC_SOURCE_FIELD)
  if (!(text instanceof Y.Text)) {
    text = new Y.Text()
    ynode.set(SPEC_SOURCE_FIELD, text)
  }
  writeText(text as Y.Text, source)
}
