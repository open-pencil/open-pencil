import type { ElementNode } from 'comark/core'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  isDesignSystemSpec,
  readSpecBlock,
  specBlockLayers,
  withSpecBlock,
  type SpecBlock
} from '@open-pencil/scene-graph/specs'

import { designFrontmatterSource, specDesignFrontmatter } from '#core/io/formats/design-md/live'
import { SPEC_PROSE_KINDS } from '#core/specs/blocks'
import { redrawSpecBlock, replaceBlockLayer } from '#core/specs/layers'
import { parseSpecBlock } from '#core/specs/parse'
import { isMarkdownElement, markdownAttribute, markdownChildren } from '#core/text/markdown/tree'

import { drawnTokenTableText, drawTokenTable, tokenTable, tokenTableText } from './table'

/** How tokens are drawn again: the layers left alone, and how each layer is written. */
export interface TokenRedrawOptions {
  skip?: ReadonlySet<string>
  write?: (draw: () => void) => void
  /** Hears each DESIGN.md front matter block written, with the Markdown it was given. */
  wrote?: (layerId: string, source: string) => void
}

/** Whether a block's tree holds a `:token`, which its Markdown names whatever it draws now. */
function hasToken(node: ElementNode): boolean {
  return markdownChildren(node).some(
    (child) => isMarkdownElement(child) && (child[0] === 'token' || hasToken(child))
  )
}

/**
 * Draws the tokens of `specs` again with their variables' values now, and writes the document's
 * tokens into a DESIGN.md front matter, leaving any other text as it is, and returns the specs
 * whose blocks changed. A block's Markdown names its tokens, so
 * a block typed into keeps its words, and a token that drew nothing draws again.
 */
export async function redrawSpecTokens(
  graph: SceneGraph,
  specs: readonly SceneNode[],
  { skip = new Set(), write = (draw) => draw(), wrote }: TokenRedrawOptions = {}
): Promise<SceneNode[]> {
  const changed = new Set<SceneNode>()
  for (const spec of specs) {
    if (await rewriteDesignFrontmatter(graph, spec, skip, write, wrote)) changed.add(spec)
    for (const { layer, block } of specBlockLayers(graph, spec)) {
      if (skip.has(layer.id)) continue
      if (block.kind === 'tokens') {
        if (await redrawTokenTable(graph, spec, layer, block, write)) changed.add(spec)
        continue
      }
      if (!SPEC_PROSE_KINDS.has(block.kind)) continue
      const { node } = await parseSpecBlock(block.source)
      if (!node || !hasToken(node)) continue
      if (await redrawSpecBlock(graph, layer, write)) changed.add(spec)
    }
  }
  return [...changed]
}

/**
 * Draws a `::tokens` block again where its collection's variables or modes changed: as a table
 * once its collection resolves, and as its Markdown once it no longer does, which keeps the
 * Markdown so the table draws again when the collection comes back.
 */
async function redrawTokenTable(
  graph: SceneGraph,
  spec: SceneNode,
  layer: SceneNode,
  block: SpecBlock,
  write: (draw: () => void) => void
): Promise<boolean> {
  const parsed = await parseSpecBlock(block.source)
  const current = graph.getNode(layer.id)
  if (!parsed.node || !current || readSpecBlock(current)?.source !== block.source) return false
  const table = tokenTable(graph, markdownAttribute(parsed.node, 'collection') ?? '')
  const drawnAsTable = current.type === 'FRAME'
  if (table && drawnAsTable) {
    if (tokenTableText(table) === drawnTokenTableText(graph, current)) return false
    write(() => drawTokenTable(graph, current, table))
    return true
  }
  if (!table && !drawnAsTable) return false
  write(() => replaceBlockLayer(graph, spec, current, parsed))
  return true
}

/**
 * Writes the document's tokens into a spec's DESIGN.md front matter, its record and the text it
 * draws, where they differ from those it holds. The front matter is the spec's own Markdown, so
 * agents and the Code tab read the tokens as they are now.
 */
async function rewriteDesignFrontmatter(
  graph: SceneGraph,
  spec: SceneNode,
  skip: ReadonlySet<string>,
  write: (draw: () => void) => void,
  wrote?: (layerId: string, source: string) => void
): Promise<boolean> {
  if (!isDesignSystemSpec(spec)) return false
  const front = specDesignFrontmatter(graph, spec)
  if (!front || skip.has(front.layer.id)) return false
  const source = await designFrontmatterSource(graph, front.source)
  const current = graph.getNode(front.layer.id)
  const block = current && readSpecBlock(current)
  if (!source || !current || !block || block.source !== front.source) return false
  write(() =>
    graph.updateNode(current.id, {
      text: source,
      pluginData: withSpecBlock(current, { ...block, source })
    })
  )
  wrote?.(current.id, source)
  return true
}
