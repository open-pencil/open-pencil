import type { ElementNode } from 'comark/core'
import { diffArrays } from 'diff'
import { compact, isEqual, pick } from 'es-toolkit'

import { elementProps } from '@open-pencil/comark'
import { Instance, instanceElementProps, type NestedRender } from '@open-pencil/design-jsx'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  specCodeFrameFields,
  specRuleFields,
  specTextFields
} from '@open-pencil/scene-graph/generated'
import { instanceMainComponent } from '@open-pencil/scene-graph/instances'
import {
  joinSpecBlocks,
  MAX_SPEC_SOURCE_LENGTH,
  readSpecBlock,
  specBlockLayers,
  withSpecBlock,
  type SpecBlock
} from '@open-pencil/scene-graph/specs'
import { appendAll } from '@open-pencil/std/arrays'

import { renderTree } from '#core/design-jsx/renderer'
import { codeText } from '#core/text/markdown/read'
import { markdownAttribute, markdownChildren } from '#core/text/markdown/tree'

import { proseFields, SPEC_PROSE_KINDS } from './blocks'
import {
  blockDefinitions,
  blockMarkdown,
  markdownDefinitions,
  parseSpecBlock,
  parseSpecBlocks,
  recordedBlockTree,
  type ParsedSpecBlock
} from './parse'
import { codeBlock, textBlock } from './text'
import { specTokenRef, specTokenSegments } from './tokens/inline'
import { drawTokenTable, tokenTable } from './tokens/table'

const BLOCK_NAMES: Readonly<Record<SpecBlock['kind'], string>> = {
  heading: 'Heading',
  paragraph: 'Paragraph',
  list: 'List',
  quote: 'Quote',
  code: 'Code',
  rule: 'Divider',
  instance: 'Instance',
  tokens: 'Tokens',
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
  block: ParsedSpecBlock,
  render: NestedRender = (tree, options) => renderTree(graph, tree, options)
): Promise<SceneNode> {
  if (!block.node) return rawLayer(graph, spec, block)
  try {
    const result = await render(Instance(elementProps(block.node)), {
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
      return textLayer(
        graph,
        spec,
        spec.id,
        block.kind,
        proseFields(node, specTokenSegments(graph, spec.id))
      )
    case 'code': {
      const frame = graph.createNode('FRAME', spec.id, {
        name: BLOCK_NAMES.code,
        width: innerWidth(spec),
        ...specCodeFrameFields()
      })
      textLayer(graph, spec, frame.id, 'code', { text: codeText(node) })
      return frame
    }
    case 'rule':
      return graph.createNode('RECTANGLE', spec.id, {
        name: BLOCK_NAMES.rule,
        width: innerWidth(spec),
        ...specRuleFields()
      })
    case 'tokens': {
      const table = tokenTable(graph, markdownAttribute(node, 'collection') ?? '')
      if (!table) return rawLayer(graph, spec, block)
      const frame = graph.createNode('FRAME', spec.id, {
        name: BLOCK_NAMES.tokens,
        width: innerWidth(spec)
      })
      drawTokenTable(graph, frame, table)
      return frame
    }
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
  block: ParsedSpecBlock,
  render?: NestedRender
): Promise<SceneNode> {
  const layer =
    staticBlockLayer(graph, spec, block) ?? (await instanceLayer(graph, spec, block, render))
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

/** What tells a block apart for matching layers to blocks: its kind and its Markdown. */
function blockKey(block: SpecBlock | null, layer: SceneNode): string {
  return block ? `${block.kind}\n${block.source}` : `layer\n${layer.id}`
}

/**
 * A layer that was a block now gone, which a changed block of the same kind may take over, so
 * what follows the layer, such as a comment's pin, follows the block: a prose block's text, or a
 * code block's frame, its text set to the new code.
 */
function takeOver(
  graph: SceneGraph,
  removed: SceneNode[],
  block: ParsedSpecBlock
): SceneNode | null {
  const { node } = block
  if (!node) return null
  const code = block.kind === 'code'
  if (!code && !SPEC_PROSE_KINDS.has(block.kind)) return null
  const index = removed.findIndex(
    (layer) => layer.type === (code ? 'FRAME' : 'TEXT') && readSpecBlock(layer)?.kind === block.kind
  )
  if (index === -1) return null
  const [layer] = removed.splice(index, 1)
  if (code) {
    const text = typedText(graph, layer)
    if (text) graph.updateNode(text.id, { text: codeText(node) })
  } else {
    graph.updateNode(
      layer.id,
      proseFields(node, specTokenSegments(graph, layer.parentId ?? layer.id))
    )
  }
  return marked(graph, layer, block)
}

/**
 * Draws parsed blocks as a spec's sublayers, one per block. Blocks are matched to the layers that
 * drew them by an array diff, so a block that did not change keeps its layer wherever it moved,
 * and a changed prose block takes over the text layer of the block it replaced, so layers keep
 * their IDs as the Markdown is edited.
 */
export async function drawSpecBlocks(
  graph: SceneGraph,
  specId: string,
  blocks: readonly ParsedSpecBlock[],
  render?: NestedRender
): Promise<void> {
  const spec = graph.getNode(specId)
  if (spec?.type !== 'SPEC') return
  const layers = graph.getChildren(spec.id)
  const changes = diffArrays(
    layers.map((layer) => blockKey(readSpecBlock(layer), layer)),
    blocks.map((block) => blockKey(block, spec))
  )
  const order: SceneNode[] = []
  const removed: SceneNode[] = []
  let oldIndex = 0
  let newIndex = 0
  for (const change of changes) {
    if (change.removed) {
      appendAll(removed, layers.slice(oldIndex, oldIndex + change.count))
      oldIndex += change.count
      continue
    }
    for (let step = 0; step < change.count; step++) {
      const block = blocks[newIndex++]
      if (!change.added) {
        order.push(layers[oldIndex++])
        continue
      }
      order.push(
        takeOver(graph, removed, block) ?? (await createBlockLayer(graph, spec, block, render))
      )
    }
  }
  for (const layer of removed) graph.deleteNode(layer.id)
  for (const [index, layer] of order.entries()) {
    if (spec.childIds[index] !== layer.id) graph.insertChildAt(layer.id, spec.id, index)
  }
}

/** The renders of each spec still running, so the next starts once the last has finished. */
const rendering = new WeakMap<SceneGraph, Map<string, Promise<unknown>>>()

/**
 * Draws a spec's Markdown as its sublayers (`drawSpecBlocks`). Renders of one spec run one after
 * another, as each reads the layers the last one left. Instance blocks render through `render`,
 * which a design JSX render drawing a `<Spec>` gives so they render within it.
 */
export async function renderSpecMarkdown(
  graph: SceneGraph,
  specId: string,
  markdown: string,
  render?: NestedRender
): Promise<void> {
  assertSpecMarkdownLength(markdown)
  const blocks = await parseSpecBlocks(markdown)
  await queueDrawing(graph, specId, () => drawSpecBlocks(graph, specId, blocks, render))
}

/** Refuses Markdown longer than a spec keeps, before anything is parsed or drawn from it. */
export function assertSpecMarkdownLength(markdown: string): void {
  if (markdown.length > MAX_SPEC_SOURCE_LENGTH)
    throw new Error(`A spec's Markdown is at most ${MAX_SPEC_SOURCE_LENGTH} characters`)
}

/**
 * Draws parsed blocks as a spec's sublayers (`drawSpecBlocks`), after any drawing of the same spec
 * still running, as each reads the layers the last one left.
 */
export function queueSpecBlocks(
  graph: SceneGraph,
  specId: string,
  blocks: readonly ParsedSpecBlock[]
): Promise<void> {
  return queueDrawing(graph, specId, () => drawSpecBlocks(graph, specId, blocks))
}

/**
 * A block a spec edit replaces: its layer, and, when given, what it showed when the edit was
 * made (`specBlockState`), which it must still show.
 */
export interface ReplacedSpecBlock {
  id: string
  shown?: unknown
}

/**
 * Replaces the blocks the layers `replaced` draw, in a run of the spec, with `blocks`, after any
 * drawing of the spec still running. A prose block takes over the text layer of a replaced block
 * of its kind, so a block split, joined, or turned into another keeps its layer where it can; the
 * other blocks are left as they are. Resolves to the layers drawn, in order, and refuses when the
 * layers are no longer a run of the spec, as a drawing before it can leave them.
 */
export function replaceSpecBlocks(
  graph: SceneGraph,
  specId: string,
  replaced: readonly ReplacedSpecBlock[],
  blocks: readonly ParsedSpecBlock[]
): Promise<SceneNode[]> {
  return queueDrawing(graph, specId, async () => {
    const spec = graph.getNode(specId)
    if (spec?.type !== 'SPEC') throw new Error('The spec is gone')
    const ids = replaced.map(({ id }) => id)
    const index = spec.childIds.indexOf(ids[0] ?? '')
    const run = spec.childIds.slice(index, index + ids.length)
    // A block changed meanwhile, as by a collaborator, keeps what it was changed to.
    const changed = replaced.some(({ id, shown }) => {
      const layer = graph.getNode(id)
      return shown !== undefined && (!layer || !isEqual(specBlockState(graph, layer), shown))
    })
    if (index === -1 || !isEqual(run, ids) || changed)
      throw new Error('The spec changed before its blocks were replaced')
    const removed = compact(run.map((id) => graph.getNode(id)))
    const drawn: SceneNode[] = []
    for (const block of blocks)
      drawn.push(takeOver(graph, removed, block) ?? (await createBlockLayer(graph, spec, block)))
    for (const layer of removed) graph.deleteNode(layer.id)
    for (const [offset, layer] of drawn.entries())
      graph.insertChildAt(layer.id, spec.id, index + offset)
    return drawn
  })
}

/** Runs `draw` once the drawing of the same spec still running has finished. */
function queueDrawing<T>(graph: SceneGraph, specId: string, draw: () => Promise<T>): Promise<T> {
  let renders = rendering.get(graph)
  if (!renders) {
    renders = new Map()
    rendering.set(graph, renders)
  }
  const previous = renders.get(specId) ?? Promise.resolve()
  const next = previous.catch(() => undefined).then(draw)
  renders.set(specId, next)
  const forget = () => {
    if (renders.get(specId) === next) renders.delete(specId)
  }
  void next.finally(forget).catch(() => undefined)
  return next
}

/** The text a block's layer is typed into: the layer itself, or a code frame's text. */
function typedText(graph: SceneGraph, layer: SceneNode): SceneNode | undefined {
  if (layer.type === 'TEXT') return layer
  return graph.getChildren(layer.id).find((child) => child.type === 'TEXT')
}

const TEXT_FIELDS = ['text', 'styleRuns', 'textParagraphs'] as const

/**
 * What a block's layer shows, to tell whether it changed: an instance's `<Instance>` props, or
 * the words and styles of its text; null for none.
 */
export function specBlockState(graph: SceneGraph, layer: SceneNode): unknown {
  if (readSpecBlock(layer)?.kind === 'instance' && layer.type === 'INSTANCE')
    return instanceElementProps(graph, layer)
  const text = typedText(graph, layer)
  return text ? pick(text, TEXT_FIELDS) : null
}

/**
 * The attributes an instance block is written with to draw `instance` again: the `<Instance>`
 * props it renders from, named as the block named them, without the name every instance of its
 * component starts with. Null when some cannot be written.
 */
function instanceAttributes(
  graph: SceneGraph,
  instance: SceneNode,
  written: Record<string, unknown>
): Record<string, unknown> | null {
  const props = instanceElementProps(graph, instance)
  if (!props) return null
  const { name, of, ...rest } = props
  const component = 'of' in written ? { of } : { component: of }
  const named = name === instanceMainComponent(graph, instance)?.name ? {} : { name }
  return { ...component, ...named, ...rest }
}

/**
 * An instance block's tree from its instance as it stands, or null while it draws what its
 * Markdown says, which then stays as written.
 */
function editedInstance(
  graph: SceneGraph,
  layer: SceneNode,
  node: ElementNode
): ElementNode | null {
  if (layer.type !== 'INSTANCE') return null
  const written = elementProps(node)
  const attributes = instanceAttributes(graph, layer, written)
  if (!attributes || isEqual(attributes, written)) return null
  // Comark writes each as the attribute syntax fits it: inline, or a YAML block of props.
  return [node[0], attributes, ...markdownChildren(node)]
}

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
  if (block.kind === 'instance') return editedInstance(graph, layer, node)
  const text = typedText(graph, layer)
  if (!text) return null
  if (block.kind === 'code') {
    return text.text === codeText(node) ? null : codeBlock(text.text, node)
  }
  if (!SPEC_PROSE_KINDS.has(block.kind)) return null
  if (drawsAs(text, proseFields(node, specTokenSegments(graph, layer.parentId ?? layer.id))))
    return null
  const tokenRef = specTokenRef(graph, layer.parentId ?? layer.id)
  return textBlock({ ...text, tokenRef }, node)
}

/**
 * The Markdown of the block `layer` draws: as it was written while its text still says the same,
 * and written by Comark from the text once it was typed into.
 */
/**
 * Each block layer of a spec with the tree its recorded Markdown gives it, read as one document
 * so a block keeps what others give it, such as a reference link's definition.
 */
async function recordedTrees(
  graph: SceneGraph,
  spec: SceneNode
): Promise<{ layer: SceneNode; block: SpecBlock; node: ElementNode | null }[]> {
  const layers = specBlockLayers(graph, spec)
  const markdown = joinSpecBlocks(layers.map(({ block }) => block))
  const parsed = await parseSpecBlocks(markdown)
  const aligned =
    parsed.length === layers.length &&
    parsed.every((entry, index) => entry.source === layers[index]?.block.source)
  if (aligned)
    return layers.map(({ layer, block }, index) => ({
      layer,
      block,
      node: parsed[index]?.node ?? null
    }))
  // Blocks that read back as others, as a block typed into another kind or one holding only
  // link definitions can, are read alone, with the spec's definitions.
  const definitions = await markdownDefinitions(markdown)
  return Promise.all(
    layers.map(async ({ layer, block }) => ({
      layer,
      block,
      node: await recordedBlockTree(block, definitions)
    }))
  )
}

async function writtenMarkdown(
  graph: SceneGraph,
  layer: SceneNode,
  block: SpecBlock,
  node: ElementNode | null
): Promise<string> {
  // A raw block shows its Markdown as written, so what is typed into it is its Markdown.
  if (block.kind === 'raw' && layer.type === 'TEXT') return layer.text
  const edited = node ? editedTree(graph, layer, block, node) : null
  if (!edited) return block.source
  // The link definitions the block carried stay with it, as other blocks may refer to them.
  const [markdown, { before, after }] = await Promise.all([
    blockMarkdown(edited),
    blockDefinitions(block.source)
  ])
  return compact([before, markdown, after]).join('\n\n')
}

/**
 * The Markdown of the block `layer` draws: as it was written while its text still says the same,
 * and written by Comark from the text once it was typed into.
 */
export async function blockLayerMarkdown(graph: SceneGraph, layer: SceneNode): Promise<string> {
  const spec = layer.parentId ? graph.getNode(layer.parentId) : undefined
  if (!spec) return readSpecBlock(layer)?.source ?? ''
  const entry = (await recordedTrees(graph, spec)).find((tree) => tree.layer.id === layer.id)
  return entry ? writtenMarkdown(graph, layer, entry.block, entry.node) : ''
}

/** A spec's Markdown: each block's, as it was written or as its edited text writes it. */
export async function readSpecMarkdown(graph: SceneGraph, spec: SceneNode): Promise<string> {
  const trees = await recordedTrees(graph, spec)
  const sources = await Promise.all(
    trees.map(async ({ layer, block, node }) => ({
      source: await writtenMarkdown(graph, layer, block, node)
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
  // A block over the limit would not read back; it keeps the Markdown it had.
  if (!block || block.source === source || source.length > MAX_SPEC_SOURCE_LENGTH) return
  graph.updateNode(layer.id, { pluginData: withSpecBlock(layer, { ...block, source }) })
}

/**
 * Draws a block's layer again from the Markdown it records, as when a collaborator's typing was
 * merged into it, and returns whether it changed: a prose block's words and marks, or a code
 * block's code. Other blocks are drawn whole when their Markdown changes.
 */
export async function redrawSpecBlock(
  graph: SceneGraph,
  layer: SceneNode,
  write: (draw: () => void) => void = (draw) => draw()
): Promise<boolean> {
  const block = readSpecBlock(layer)
  if (!block) return false
  const { node } = await parseSpecBlock(block.source)
  const current = graph.getNode(layer.id)
  if (!node || !current || readSpecBlock(current)?.source !== block.source) return false
  if (block.kind === 'code') {
    const text = typedText(graph, current)
    const code = codeText(node)
    if (!text || text.text === code) return false
    write(() => graph.updateNode(text.id, { text: code }))
    return true
  }
  if (!SPEC_PROSE_KINDS.has(block.kind) || current.type !== 'TEXT') return false
  const fields = proseFields(node, specTokenSegments(graph, current.parentId ?? current.id))
  if (drawsAs(current, fields)) return false
  write(() => graph.updateNode(current.id, pick(fields, TEXT_FIELDS)))
  return true
}

/**
 * Draws `layer`'s static block again as a new layer in its place, as a token table does once the
 * collection it names appears or goes; null for an instance block, which loads what it draws.
 */
export function replaceBlockLayer(
  graph: SceneGraph,
  spec: SceneNode,
  layer: SceneNode,
  block: ParsedSpecBlock
): SceneNode | null {
  const index = spec.childIds.indexOf(layer.id)
  const fresh = appendSpecBlock(graph, spec, block)
  if (!fresh) return null
  graph.insertChildAt(fresh.id, spec.id, index)
  graph.deleteNode(layer.id)
  return fresh
}
