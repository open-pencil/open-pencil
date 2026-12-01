import type { ComarkPlugin, ElementNode, Node } from 'comark/core'
import { createMarkdownParser } from 'comark/core'
import attributes from 'comark/plugins/attributes'
import components from 'comark/plugins/components'
import taskList from 'comark/plugins/task-list'
import { renderMarkdown } from 'comark/render'
import * as v from 'valibot'

import type { SpecBlock, SpecBlockKind } from '@open-pencil/scene-graph/specs'

/** The component name an `::instance` block is written with. */
export const SPEC_INSTANCE_COMPONENT = 'instance'

/** A block of a spec's Markdown: its kind, the lines it was written on, and Comark's tree of it. */
export interface ParsedSpecBlock extends SpecBlock {
  node: ElementNode | null
}

/** Where a top-level Markdown token starts; the next one's start ends it. */
interface BlockToken {
  level: number
  nesting: number
  map: [number, number] | null
}

const BLOCK_KINDS: Readonly<Record<string, SpecBlockKind>> = {
  h1: 'heading',
  h2: 'heading',
  h3: 'heading',
  h4: 'heading',
  h5: 'heading',
  h6: 'heading',
  p: 'paragraph',
  ul: 'list',
  ol: 'list',
  blockquote: 'quote',
  pre: 'code',
  hr: 'rule',
  [SPEC_INSTANCE_COMPONENT]: 'instance'
}

export function isElement(node: Node | undefined): node is ElementNode {
  return Array.isArray(node)
}

/** An element's children, after its tag and attributes. */
export function childrenOf(node: ElementNode): Node[] {
  const [, , ...children] = node
  return children
}

function blockKind(node: ElementNode | null): SpecBlockKind {
  if (!node) return 'raw'
  const kind = BLOCK_KINDS[node[0]] ?? 'raw'
  // A paragraph of nothing but an image has no words to edit; it is kept as written.
  const children = childrenOf(node)
  const imageOnly =
    children.length > 0 && children.every((child) => isElement(child) && child[0] === 'img')
  return kind === 'paragraph' && imageOnly ? 'raw' : kind
}

/** A parser of the Markdown a spec is written in, which hands `capture` the tokens it read. */
function parser(capture?: (tokens: BlockToken[]) => void) {
  const plugins: ComarkPlugin[] = [components(), attributes(), taskList()]
  if (capture)
    plugins.push({ name: 'open-pencil-spec-blocks', post: (state) => capture(state.tokens) })
  return createMarkdownParser({ plugins })
}

/** Comark's tree of one block's Markdown: its one top-level element. */
async function parseBlock(source: string): Promise<ElementNode | null> {
  const parsed = await parser()(source)
  return parsed.nodes.find(isElement) ?? null
}

/**
 * The blocks of a spec's Markdown. Comark reads where each top-level block starts; a block runs to
 * the line before the next, so a component's closing `::` stays with it, and each is read again
 * on its own for its tree.
 */
export async function parseSpecBlocks(markdown: string): Promise<ParsedSpecBlock[]> {
  let tokens: BlockToken[] = []
  await parser((captured) => {
    tokens = captured
  })(markdown)
  const lines = markdown.split('\n')
  const starts = tokens.flatMap((token) =>
    token.level === 0 && token.nesting !== -1 && token.map ? [token.map[0]] : []
  )
  // Blank lines around a block go, but its first line keeps its indent, as indented code needs.
  const sources = starts
    .map((from, order) =>
      lines
        .slice(from, starts[order + 1] ?? lines.length)
        .join('\n')
        .replace(/^(?:[ \t]*\n)+/, '')
        .trimEnd()
    )
    .filter((source) => source.trim() !== '')
  return Promise.all(sources.map((source) => parseSpecBlock(source)))
}

/** One block's kind and Comark tree, read from the Markdown it is written as. */
export async function parseSpecBlock(source: string): Promise<ParsedSpecBlock> {
  const node = await parseBlock(source)
  return { kind: blockKind(node), source, node }
}

const jsonSchema = v.pipe(v.string(), v.parseJson())

/**
 * An element's attributes, with `:name` ones read as JSON values, as Comark passes them to
 * components.
 */
export function elementAttributes(node: ElementNode): Record<string, unknown> {
  const attributes: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(node[1])) {
    if (name.startsWith(':') && typeof value === 'string') {
      const parsed = v.safeParse(jsonSchema, value)
      attributes[name.slice(1)] = parsed.success ? parsed.output : value
    } else {
      attributes[name] = value
    }
  }
  return attributes
}

/** A block's Markdown, written by Comark from its tree. */
export async function blockMarkdown(node: ElementNode): Promise<string> {
  return (await renderMarkdown({ nodes: [node] })).trim()
}
