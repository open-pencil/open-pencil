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
  // A paragraph with an image keeps it only as Markdown, so it is kept as written.
  const image = childrenOf(node).some((child) => isElement(child) && child[0] === 'img')
  return kind === 'paragraph' && image ? 'raw' : kind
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

/** A block's lines without the blank lines around it; its first line's indent and its code stay. */
export function blockLines(lines: readonly string[]): string {
  return lines
    .join('\n')
    .replace(/^(?:[ \t]*\n)+/, '')
    .replace(/(?:\n[ \t]*)+$/, '')
}

/**
 * The blocks of a spec's Markdown, each with the lines it was written on and its tree in the
 * document's. Comark reads where each top-level block starts; a block runs to the line before the
 * next, so a component's closing `::` and a link definition stay with it. Read as one document, a
 * block keeps what others give it, such as a reference link's definition.
 */
export async function parseSpecBlocks(markdown: string): Promise<ParsedSpecBlock[]> {
  let tokens: BlockToken[] = []
  const parsed = await parser((captured) => {
    tokens = captured
  })(markdown)
  const lines = markdown.split('\n')
  const starts = tokens.flatMap((token) =>
    token.level === 0 && token.nesting !== -1 && token.map ? [token.map[0]] : []
  )
  const nodes = parsed.nodes.filter(isElement)
  const sources = starts.map((from, order) =>
    blockLines(lines.slice(from, starts[order + 1] ?? lines.length))
  )
  // Each top-level block is one element of the tree; should they ever differ, each is read alone.
  if (nodes.length !== sources.length)
    return Promise.all(
      sources.filter((source) => source.trim()).map((source) => parseSpecBlock(source))
    )
  return sources.flatMap((source, index) => {
    const node = nodes[index] ?? null
    return source.trim() ? [{ kind: blockKind(node), source, node }] : []
  })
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
