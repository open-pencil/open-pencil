import type { ElementNode } from 'comark/core'

import type { SceneNode } from '@open-pencil/scene-graph'
import {
  SPEC_FONT_FAMILY,
  SPEC_FONT_WEIGHT,
  specHeadingFields
} from '@open-pencil/scene-graph/generated'
import type { SpecBlockKind } from '@open-pencil/scene-graph/specs'

import { HEADING_TAGS } from '#core/text/markdown/read'

import { blockText, type SpecTokenReader } from './text'

/** Blocks whose words are a text typed into in place. */
export const SPEC_PROSE_KINDS: ReadonlySet<SpecBlockKind> = new Set([
  'heading',
  'paragraph',
  'list',
  'quote'
])

/**
 * The fields of the text a prose block is drawn as, from Comark's tree of it: a heading's size
 * by its level, a quote in italic, and its words, marks, and list items.
 */
export function proseFields(node: ElementNode, token?: SpecTokenReader): Partial<SceneNode> {
  const level = HEADING_TAGS.get(node[0])
  if (level !== undefined) {
    const style = specHeadingFields(level)
    const base = { fontFamily: SPEC_FONT_FAMILY, fontWeight: style.fontWeight, italic: false }
    return { ...style, ...blockText(node, base, token) }
  }
  const italic = node[0] === 'blockquote'
  const base = { fontFamily: SPEC_FONT_FAMILY, fontWeight: SPEC_FONT_WEIGHT, italic }
  return blockText(node, base, token)
}
