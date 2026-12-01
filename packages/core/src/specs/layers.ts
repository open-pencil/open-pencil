import type { ElementNode } from 'comark/core'
import { isEqual } from 'es-toolkit'

import { Instance } from '@open-pencil/design-jsx'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  specCodeFrameFields,
  specRuleFields,
  specTextFields
} from '@open-pencil/scene-graph/generated'
import {
  joinSpecBlocks,
  readSpecBlock,
  specBlockLayers,
  withSpecBlock,
  type SpecBlock
} from '@open-pencil/scene-graph/specs'

import { renderTree } from '#core/design-jsx/renderer'

import { proseFields, SPEC_PROSE_KINDS } from './blocks'
import {
  blockMarkdown,
  elementAttributes,
  parseSpecBlock,
  parseSpecBlocks,
  type ParsedSpecBlock
} from './parse'
import { codeBlock, codeBlockText, textBlock } from './text'

const BLOCK_NAMES: Readonly<Record<SpecBlock['kind'], string>> = {
  heading: 'Heading',
  paragraph: 'Paragraph',
  list: 'List',
  quote: 'Quote',
  code: 'Code',
  rule: 'Divider',
  instance: 'Instance',
  raw: 'Markdown'
}

/** The width a block's layer starts at, before the spec's layout stretches it. */
function innerWidth(spec: SceneNode): number {
  return Math.max(spec.width - spec.paddingLeft - spec.paddingRight, 1)
}

function textLayer(
  graph: SceneGraph,
  spec: SceneNode,
  parentId: string,
  kind: SpecBlock['kind'],
  fields: Partial<SceneNode>
): SceneNode {
  return graph.createNode('TEXT', parentId, {
    name: BLOCK_NAMES[kind],
    width: innerWidth(spec),
    ...specTextFields(kind),
    ...fields
  })
}

function rawLayer(graph: SceneGraph, spec: SceneNode, block: SpecBlock): SceneNode {
  return textLayer(graph, spec, spec.id, 'raw', { text: block.source })
}

/**
 * The layer that draws an instance block: an instance rendered as design JSX's `<Instance>`
 * from the block's attributes, or the block's Markdown when no component matches them.
 */
async function instanceLayer(
  graph: SceneGraph,
  spec: SceneNode,
  block: ParsedSpecBlock
): Promise<SceneNode> {
  if (!block.node) return rawLayer(graph, spec, block)
  try {
    const result = await renderTree(graph, Instance(elementAttributes(block.node)), {
      parentId: spec.id,
      deferLayout: true
    })
    const instance = graph.getNode(result.id)
    if (instance) return instance
  } catch (error) {
    // An instance that cannot render shows the Markdown it was written as.
    console.warn('A spec instance block did not render:', error)
  }
  return rawLayer(graph, spec, block)
}

/**
 * The layer that draws a block whose layer needs nothing loaded, which is any but an instance
 * block; null for an instance block.
 */
function staticBlockLayer(
  graph: SceneGraph,
  spec: SceneNode,
  block: ParsedSpecBlock
): SceneNode | null {
  const { node } = block
  if (!node) return rawLayer(graph, spec, block)
  switch (block.kind) {
    case 'heading':
    case 'paragraph':
    case 'list':
    case 'quote':
      return textLayer(graph, spec, spec.id, block.kind, proseFields(node))
    case 'code': {
      const frame = graph.createNode('FRAME', spec.id, {
        name: BLOCK_NAMES.code,
        width: innerWidth(spec),
        ...specCodeFrameFields()
      })
      textLayer(graph, spec, frame.id, 'code', { text: codeBlockText(node) })
      return frame
    }
    case 'rule':
      return graph.createNode('RECTANGLE', spec.id, {
        name: BLOCK_NAMES.rule,
        width: innerWidth(spec),
        ...specRuleFields()
      })
    case 'raw':
      return rawLayer(graph, spec, block)
    default:
      return null
  }
}

function marked(graph: SceneGraph, layer: SceneNode, block: SpecBlock): SceneNode {
  graph.updateNode(layer.id, {
    pluginData: withSpecBlock(layer, { kind: block.kind, source: block.source })
  })
  return layer
}

async function createBlockLayer(
  graph: SceneGraph,
  spec: SceneNode,
  block: ParsedSpecBlock
): Promise<SceneNode> {
  const layer = staticBlockLayer(graph, spec, block) ?? (await instanceLayer(graph, spec, block))
  return marked(graph, layer, block)
}

/**
 * Adds a block to the end of a spec, for blocks that need nothing loaded, such as the heading a
 * new spec starts with; null for an instance block.
 */
export function appendSpecBlock(
  graph: SceneGraph,
  spec: SceneNode,
  block: ParsedSpecBlock
): SceneNode | null {
  const layer = staticBlockLayer(graph, spec, block)
  return layer ? marked(graph, layer, block) : null
}

function sameBlock(a: SpecBlock | null, b: SpecBlock): boolean {
  return a !== null && a.kind === b.kind && a.source === b.source
}

/**
 * Draws a spec's Markdown as its sublayers, one per block. A block that has not changed keeps
 * its layer, and a prose block that has keeps its text layer with new words, so layers keep
 * their IDs as the Markdown is edited.
 */
export async function renderSpecMarkdown(
  graph: SceneGraph,
  specId: string,
  markdown: string
): Promise<void> {
  const blocks = await parseSpecBlocks(markdown)
  const spec = graph.getNode(specId)
  if (spec?.type !== 'SPEC') return
  const layers = graph.getChildren(spec.id)
  for (const [index, block] of blocks.entries()) {
    const current = layers.at(index)
    const drawn = current ? readSpecBlock(current) : null
    if (current && sameBlock(drawn, block)) continue
    if (
      block.node &&
      current?.type === 'TEXT' &&
      drawn?.kind === block.kind &&
      SPEC_PROSE_KINDS.has(block.kind)
    ) {
      graph.updateNode(current.id, proseFields(block.node))
      marked(graph, current, block)
      continue
    }
    const layer = await createBlockLayer(graph, spec, block)
    graph.insertChildAt(layer.id, spec.id, index)
    if (current) graph.deleteNode(current.id)
  }
  for (const extra of graph.getChildren(spec.id).slice(blocks.length)) graph.deleteNode(extra.id)
}

/** The text a block's layer is typed into: the layer itself, or a code frame's text. */
function typedText(graph: SceneGraph, layer: SceneNode): SceneNode | undefined {
  if (layer.type === 'TEXT') return layer
  return graph.getChildren(layer.id).find((child) => child.type === 'TEXT')
}

const TEXT_FIELDS = ['text', 'styleRuns', 'textParagraphs'] as const

function drawsAs(text: SceneNode, fields: Partial<SceneNode>): boolean {
  return TEXT_FIELDS.every((field) => isEqual(text[field], fields[field]))
}

/**
 * The tree an edited block writes back, or null while its text still draws what its Markdown
 * says, which then stays as written.
 */
function editedTree(
  graph: SceneGraph,
  layer: SceneNode,
  block: SpecBlock,
  node: ElementNode
): ElementNode | null {
  const text = typedText(graph, layer)
  if (!text) return null
  if (block.kind === 'code') {
    return text.text === codeBlockText(node) ? null : codeBlock(text.text, node)
  }
  if (!SPEC_PROSE_KINDS.has(block.kind) || drawsAs(text, proseFields(node))) return null
  return textBlock(text, node)
}

/**
 * The Markdown of the block `layer` draws: as it was written while its text still says the same,
 * and written by Comark from the text once it was typed into.
 */
export async function blockLayerMarkdown(graph: SceneGraph, layer: SceneNode): Promise<string> {
  const block = readSpecBlock(layer)
  if (!block) return ''
  const { node } = await parseSpecBlock(block.source)
  const edited = node ? editedTree(graph, layer, block, node) : null
  return edited ? blockMarkdown(edited) : block.source
}

/** A spec's Markdown: each block's, as it was written or as its edited text writes it. */
export async function readSpecMarkdown(graph: SceneGraph, spec: SceneNode): Promise<string> {
  const sources = await Promise.all(
    specBlockLayers(graph, spec).map(async ({ layer }) => ({
      source: await blockLayerMarkdown(graph, layer)
    }))
  )
  return joinSpecBlocks(sources)
}

/**
 * The spec's Markdown as its blocks last recorded it, without reading their text: what a
 * synchronous reader such as design JSX export writes. `readSpecMarkdown` is exact.
 */
export function recordedSpecMarkdown(graph: SceneGraph, spec: SceneNode): string {
  return joinSpecBlocks(specBlockLayers(graph, spec).map(({ block }) => block))
}

/** The spec layer `node` is a block of or sits in a block of, and that block's layer. */
export function specBlockOf(
  graph: SceneGraph,
  node: SceneNode
): { spec: SceneNode; layer: SceneNode } | null {
  const spec = graph.closest(node.id, (candidate) => candidate.type === 'SPEC')
  const layer = spec && graph.closest(node.id, (candidate) => candidate.parentId === spec.id)
  return spec && layer ? { spec, layer } : null
}

/** The block's layer with its recorded Markdown replaced, once its text was typed into. */
export function recordBlockMarkdown(graph: SceneGraph, layer: SceneNode, source: string): void {
  const block = readSpecBlock(layer)
  if (!block || block.source === source) return
  graph.updateNode(layer.id, { pluginData: withSpecBlock(layer, { ...block, source }) })
}
