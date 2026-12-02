import { isEqual, pick } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { readSpecBlock, specBlockLayers, type SpecBlock } from '@open-pencil/scene-graph/specs'

import { proseFields, SPEC_PROSE_KINDS } from '#core/specs/blocks'
import { parseSpecBlock } from '#core/specs/parse'
import { markdownAttribute } from '#core/text/markdown/tree'

import { specTokenSegments, tokenOf } from './inline'
import { drawnTokenTableText, drawTokenTable, tokenTable, tokenTableText } from './table'

/** The text fields a token is drawn into. */
const TEXT_FIELDS = ['text', 'styleRuns', 'textParagraphs'] as const

/** How tokens are drawn again: the layers left alone, and how each layer is written. */
export interface TokenRedrawOptions {
  skip?: ReadonlySet<string>
  write?: (draw: () => void) => void
}

/**
 * Draws the tokens of `specs` again with their variables' values now, leaving any other text
 * as it is, and returns the specs whose blocks changed. A block's Markdown names its tokens, so
 * a block typed into keeps its words.
 */
export async function redrawSpecTokens(
  graph: SceneGraph,
  specs: readonly SceneNode[],
  { skip = new Set(), write = (draw) => draw() }: TokenRedrawOptions = {}
): Promise<SceneNode[]> {
  const changed = new Set<SceneNode>()
  for (const spec of specs) {
    for (const { layer, block } of specBlockLayers(graph, spec)) {
      if (block.kind === 'tokens' && layer.type === 'FRAME') {
        if (await redrawTokenTable(graph, layer, block, write)) changed.add(spec)
        continue
      }
      if (skip.has(layer.id) || layer.type !== 'TEXT' || !SPEC_PROSE_KINDS.has(block.kind)) continue
      if (!layer.styleRuns.some((run) => tokenOf(run.style) !== null)) continue
      const { node } = await parseSpecBlock(block.source)
      const current = graph.getNode(layer.id)
      if (!node || current?.type !== 'TEXT' || readSpecBlock(current)?.source !== block.source)
        continue
      const fields = proseFields(node, specTokenSegments(graph, spec.id))
      const drawn = pick(fields, TEXT_FIELDS)
      if (isEqual(pick(current, TEXT_FIELDS), drawn)) continue
      write(() => graph.updateNode(current.id, drawn))
      changed.add(spec)
    }
  }
  return [...changed]
}

/** Draws a `::tokens` table again where its collection's variables or modes changed. */
async function redrawTokenTable(
  graph: SceneGraph,
  frame: SceneNode,
  block: SpecBlock,
  write: (draw: () => void) => void
): Promise<boolean> {
  const { node } = await parseSpecBlock(block.source)
  const current = graph.getNode(frame.id)
  if (!node || !current || readSpecBlock(current)?.source !== block.source) return false
  const table = tokenTable(graph, markdownAttribute(node, 'collection') ?? '')
  if (!table || tokenTableText(table) === drawnTokenTableText(graph, current)) return false
  write(() => drawTokenTable(graph, current, table))
  return true
}
