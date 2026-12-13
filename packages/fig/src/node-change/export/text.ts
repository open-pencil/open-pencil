import type { SceneNode } from '@open-pencil/scene-graph'
import { hasInstanceOverride } from '@open-pencil/scene-graph/instances'
import { FACE_KEYS } from '@open-pencil/scene-graph/shared-styles'

import { applyTextRunReferences } from '../text/run-references'
import type { KiwiNodeChange, SceneNodeToKiwiContext } from './context'

const GLYPH_FONT_FIELDS = [...FACE_KEYS, 'fontStyle', 'fontSize'] as const

/**
 * A text property or font override can give a copy its own glyphs. Use its
 * path, both for a new file and when comparing a save with its archive. Once
 * editing clears those glyphs the comparison can then remove the old run.
 */
export function occurrenceText(context: SceneNodeToKiwiContext, child: SceneNode) {
  if (
    child.type !== 'TEXT' ||
    !child.componentId ||
    !child.derivedTextGlyphs?.length ||
    !context.fontDigestMap
  )
    return undefined
  const source = context.graph.getNode(child.componentId)
  if (source?.type !== 'TEXT') return undefined
  // A font override can change the outlines, but cannot claim different characters.
  const ownsGlyphs =
    source.text !== child.text
      ? child.componentPropertyReferences.some((ref) => ref.field === 'TEXT')
      : GLYPH_FONT_FIELDS.some(
          (key) => source[key] !== child[key] && hasInstanceOverride(context.graph, child.id, key)
        )
  if (!ownsGlyphs) return undefined
  const record: KiwiNodeChange = {}
  context.serializeTextProps(
    { ...child },
    record,
    context.graph,
    context.fontDigestMap,
    context.blobs
  )
  return record.derivedTextData ? { derivedTextData: record.derivedTextData } : undefined
}

/** A text's props, and what its ranges refer to, which needs the document's identities. */
export function serializeText(
  context: SceneNodeToKiwiContext,
  node: SceneNode,
  nc: KiwiNodeChange
): void {
  context.serializeTextProps(node, nc, context.graph, context.fontDigestMap, context.blobs)
  if (nc.textData) applyTextRunReferences(context, node, nc.textData)
}
