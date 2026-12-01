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
  withSpec,
  withSpecBlock,
  type SpecBlock
} from '@open-pencil/scene-graph/specs'

import { renderTree } from '#core/design-jsx/renderer'

import { blockSource, codeText, proseFields, SPEC_PROSE_KINDS } from './blocks'
import { parseInstanceAttributes, parseSpecBlocks } from './parse'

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
  block: SpecBlock,
  fields: Partial<SceneNode>
): SceneNode {
  return graph.createNode('TEXT', parentId, {
    name: BLOCK_NAMES[block.kind],
    width: innerWidth(spec),
    ...specTextFields(block.kind),
    ...fields
  })
}

/**
 * The layer that draws an instance block: an instance rendered as design JSX's `<Instance>`
 * from the block's attributes, or the block's Markdown when no component matches them.
 */
async function instanceLayer(
  graph: SceneGraph,
  spec: SceneNode,
  block: SpecBlock
): Promise<SceneNode> {
  try {
    const props = await parseInstanceAttributes(block.source)
    const result = await renderTree(graph, Instance(props), {
      parentId: spec.id,
      deferLayout: true
    })
    const instance = graph.getNode(result.id)
    if (instance) return instance
  } catch (error) {
    // An instance that cannot render shows the Markdown it was written as.
    console.warn('A spec instance block did not render:', error)
  }
  return textLayer(graph, spec, spec.id, { ...block, kind: 'raw' }, { text: block.source })
}

/**
 * The layer that draws a block whose layer needs nothing loaded, which is any but an instance
 * block; null for an instance block.
 */
function staticBlockLayer(graph: SceneGraph, spec: SceneNode, block: SpecBlock): SceneNode | null {
  switch (block.kind) {
    case 'heading':
    case 'paragraph':
    case 'list':
    case 'quote':
      return textLayer(graph, spec, spec.id, block, proseFields(block))
    case 'code': {
      const frame = graph.createNode('FRAME', spec.id, {
        name: BLOCK_NAMES.code,
        width: innerWidth(spec),
        ...specCodeFrameFields()
      })
      textLayer(graph, spec, frame.id, block, { text: codeText(block.source) })
      return frame
    }
    case 'rule':
      return graph.createNode('RECTANGLE', spec.id, {
        name: BLOCK_NAMES.rule,
        width: innerWidth(spec),
        ...specRuleFields()
      })
    case 'raw':
      return textLayer(graph, spec, spec.id, block, { text: block.source })
    default:
      return null
  }
}

function marked(graph: SceneGraph, layer: SceneNode, block: SpecBlock): SceneNode {
  graph.updateNode(layer.id, { pluginData: withSpecBlock(layer, block) })
  return layer
}

async function createBlockLayer(
  graph: SceneGraph,
  spec: SceneNode,
  block: SpecBlock
): Promise<SceneNode> {
  const layer = staticBlockLayer(graph, spec, block) ?? (await instanceLayer(graph, spec, block))
  return marked(graph, layer, block)
}

/**
 * Adds a block to the end of a spec and its Markdown, for blocks that need nothing loaded, such
 * as the heading a new spec starts with; null for an instance block.
 */
export function appendSpecBlock(
  graph: SceneGraph,
  spec: SceneNode,
  block: SpecBlock
): SceneNode | null {
  const layer = staticBlockLayer(graph, spec, block)
  if (!layer) return null
  marked(graph, layer, block)
  const markdown = joinSpecBlocks(specBlockLayers(graph, spec).map((drawn) => drawn.block))
  graph.updateNode(spec.id, { pluginData: withSpec(spec, { source: markdown }) })
  return layer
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
  graph.updateNode(spec.id, { pluginData: withSpec(spec, { source: markdown }) })
  const layers = graph.getChildren(spec.id)
  for (const [index, block] of blocks.entries()) {
    const current = layers.at(index)
    const drawn = current ? readSpecBlock(current) : null
    if (current && sameBlock(drawn, block)) continue
    if (
      current?.type === 'TEXT' &&
      drawn?.kind === block.kind &&
      SPEC_PROSE_KINDS.has(block.kind)
    ) {
      graph.updateNode(current.id, {
        ...proseFields(block),
        pluginData: withSpecBlock(current, block)
      })
      continue
    }
    const layer = await createBlockLayer(graph, spec, block)
    graph.insertChildAt(layer.id, spec.id, index)
    if (current) graph.deleteNode(current.id)
  }
  for (const extra of graph.getChildren(spec.id).slice(blocks.length)) graph.deleteNode(extra.id)
}

/**
 * Writes the block a text of a spec draws back into the block and the spec's Markdown, after
 * the text was typed into. Returns whether the Markdown changed.
 */
export function syncSpecText(graph: SceneGraph, text: SceneNode): boolean {
  const spec = graph.closest(text.id, (node) => node.type === 'SPEC')
  if (!spec) return false
  const layer = graph.closest(text.id, (node) => node.parentId === spec.id)
  const block = layer ? readSpecBlock(layer) : null
  if (!layer || !block) return false
  const source = blockSource(block, text)
  if (source === block.source) return false
  graph.updateNode(layer.id, { pluginData: withSpecBlock(layer, { ...block, source }) })
  const markdown = joinSpecBlocks(specBlockLayers(graph, spec).map(({ block }) => block))
  graph.updateNode(spec.id, { pluginData: withSpec(spec, { source: markdown }) })
  return true
}
