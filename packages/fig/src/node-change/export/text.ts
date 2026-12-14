import type { SceneNode } from '@open-pencil/scene-graph'
import { hasInstanceOverride } from '@open-pencil/scene-graph/instances'

import { applyTextRunReferences } from '../text/run-references'
import type { KiwiNodeChange, SceneNodeToKiwiContext } from './context'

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
  // An authored characters override owns its run, just like a text property assignment.
  const ownsGlyphs =
    source.text !== child.text
      ? hasInstanceOverride(context.graph, child.id, 'text') ||
        child.componentPropertyReferences.some((ref) => ref.field === 'TEXT')
      : (['fontFamily', 'fontStyle', 'fontWeight', 'italic', 'fontSize'] as const).some(
          (key) => source[key] !== child[key] && hasInstanceOverride(context.graph, child.id, key)
        )
  if (!ownsGlyphs) return undefined
  const record: KiwiNodeChange = {}
  // The text serializer replaces export-only plugin data on its input.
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
