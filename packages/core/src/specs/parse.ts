import { createMarkdownParser } from 'comark/core'
import type { ComarkPlugin, ElementNode, MarkdownExitPlugin } from 'comark/core'
import attributes from 'comark/plugins/attributes'
import components from 'comark/plugins/components'
import frontmatter from 'comark/plugins/frontmatter'
import taskList from 'comark/plugins/task-list'
import { renderMarkdown } from 'comark/render'
import { compact } from 'es-toolkit'

import type { SpecBlock, SpecBlockKind } from '@open-pencil/scene-graph/specs'

import { isMarkdownElement, markdownChildren } from '#core/text/markdown/tree'

import { emptyTaskList } from './text'
import {
  referenceText,
  SPEC_TOKEN_REFERENCE,
  SPEC_TOKEN_TAG,
  tokenReferences
} from './tokens/reference'
import { SPEC_TOKENS_COMPONENT } from './tokens/table'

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
  tag: string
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
  [SPEC_INSTANCE_COMPONENT]: 'instance',
  [SPEC_TOKENS_COMPONENT]: 'tokens'
}

export function specBlockKind(node: ElementNode | null): SpecBlockKind {
  if (!node) return 'raw'
  const kind = BLOCK_KINDS[node[0]] ?? 'raw'
  // A paragraph with an image keeps it only as Markdown, so it is kept as written.
  const image = markdownChildren(node).some(
    (child) => isMarkdownElement(child) && child[0] === 'img'
  )
  return kind === 'paragraph' && image ? 'raw' : kind
}

/** What a parse hands back besides Comark's tree. */
interface ParseHooks {
  /** The block tokens it read. */
  tokens?: (tokens: BlockToken[]) => void
  /**
   * The lines of each top-level link reference definition, such as `[d]: /docs`, which the
   * parser reads into its references and leaves no token for in the tree.
   */
  definitions?: (lines: [number, number][]) => void
  /** The Markdown after its front matter, which Comark reads apart from the blocks. */
  body?: (markdown: string) => void
}

/** Hands `found` the line ranges of the top-level reference definitions, before they are dropped. */
function definitionLines(found: (lines: [number, number][]) => void): MarkdownExitPlugin {
  return (md) => {
    md.core.ruler.before('strip_references', 'open-pencil-spec-definitions', (state) => {
      found(
        state.tokens.flatMap((token) =>
          token.type === 'reference_definition' && token.level === 0 && token.map ? [token.map] : []
        )
      )
    })
  }
}

/**
 * Comark's front matter reader, except that front matter whose YAML does not read stays in the
 * Markdown, read as the blocks it is written as, so a file with a typo in it still opens.
 */
function readableFrontmatter(): ComarkPlugin {
  const plugin = frontmatter()
  return {
    ...plugin,
    pre: (state) => {
      try {
        return plugin.pre?.(state)
      } catch {
        return undefined
      }
    }
  }
}

/** A parser of the Markdown a spec is written in. */
function parser(hooks: ParseHooks = {}) {
  // Front matter is Comark's to read: it is no block, so a `---` fence does not read as a rule.
  const plugins: ComarkPlugin[] = [
    readableFrontmatter(),
    components(),
    attributes(),
    taskList(),
    tokenReferences()
  ]
  const { tokens, definitions, body } = hooks
  if (body) plugins.push({ name: 'open-pencil-spec-body', pre: (state) => body(state.markdown) })
  if (tokens)
    plugins.push({ name: 'open-pencil-spec-blocks', post: (state) => tokens(state.tokens) })
  if (definitions)
    plugins.push({
      name: 'open-pencil-spec-definitions',
      markdownItPlugins: [definitionLines(definitions)]
    })
  return createMarkdownParser({ plugins })
}

/**
 * Comark's tree of one block's Markdown: its one top-level element. A block Comark keeps no
 * element for, as it keeps none for an empty heading such as `##`, is the empty element its
 * opening token names.
 */
async function parseBlock(source: string): Promise<ElementNode | null> {
  let tokens: BlockToken[] = []
  const parsed = await parser({
    tokens: (captured) => {
      tokens = captured
    }
  })(source)
  const element = parsed.nodes.find(isMarkdownElement)
  if (element) return element
  const opening = tokens.find((token) => token.level === 0 && token.nesting === 1 && token.tag)
  return opening ? [opening.tag, {}] : null
}

/** A block's lines without the blank lines around it; its first line's indent and its code stay. */
export function blockLines(lines: readonly string[]): string {
  return lines
    .join('\n')
    .replace(/^(?:[ \t]*\n)+/, '')
    .replace(/(?:\n[ \t]*)+$/, '')
}

/** The lines a block of a spec's Markdown is written on, from its first to its last with words. */
export interface SpecBlockLines {
  /** The block's first line, counting from 0. */
  firstLine: number
  /** The block's last line that is not blank, counting from 0. */
  lastLine: number
}

/**
 * Where each top-level block of `markdown` starts and its source, as the parse draws them: Comark
 * reads where each block starts, a block runs to the line before the next, and what comes before
 * the first, such as a link definition, which leaves no token of its own, stays with it.
 */
async function blockSpans(markdown: string) {
  let tokens: BlockToken[] = []
  let body = markdown
  const parsed = await parser({
    tokens: (captured) => {
      tokens = captured
    },
    body: (rest) => {
      body = rest
    }
  })(markdown)
  const lines = markdown.split('\n')
  // Comark reads what follows the front matter's closing fence, from that fence's line on; the
  // front matter, fences included, is a block of its own, kept as written.
  const offset = lines.length - body.split('\n').length
  const matter = offset > 0
  const starts = tokens.flatMap((token) =>
    token.level === 0 && token.nesting !== -1 && token.map ? [token.map[0] + offset] : []
  )
  // Markdown of no block at all stays as one block of its own.
  const first = matter ? offset + 1 : 0
  if (starts.length > 0) starts[0] = first
  else if (body.trim()) starts.push(first)
  if (matter) starts.unshift(0)
  const spans = starts.map((from, order) => {
    const end = starts[order + 1] ?? lines.length
    const source = blockLines(lines.slice(from, end))
    let to = end - 1
    while (to > from && !lines[to]?.trim()) to--
    return { from, to, source }
  })
  return { spans, nodes: parsed.nodes.filter(isMarkdownElement), matter }
}

/**
 * The blocks of a spec's Markdown, each with the lines it was written on and its tree in the
 * document's. A block runs to the line before the next, so a component's closing `::` and a link
 * definition stay with it. Read as one document, a block keeps what others give it, such as a
 * reference link's definition.
 */
export async function parseSpecBlocks(markdown: string): Promise<ParsedSpecBlock[]> {
  const { spans, nodes, matter } = await blockSpans(markdown)
  const sources = spans.map((span) => span.source)
  // Front matter has no element in the tree: it is a raw block, shown and kept as written.
  const front = matter ? [{ kind: 'raw' as const, source: sources[0] ?? '', node: null }] : []
  const rest = matter ? sources.slice(1) : sources
  // Each top-level block is one element of the tree; should they ever differ, each is read alone.
  if (nodes.length !== rest.length)
    return [
      ...front,
      ...(await Promise.all(
        rest.filter((source) => source.trim()).map((source) => parseSpecBlock(source))
      ))
    ]
  const blocks = await Promise.all(
    rest.map(async (source, index) => {
      const node = await readBack(source, nodes[index] ?? null)
      return { kind: specBlockKind(node), source, node }
    })
  )
  return [...front, ...blocks].filter(({ source }) => source.trim())
}

/**
 * The lines each block `parseSpecBlocks` reads from `markdown` is written on, in the same order,
 * so the blocks a spec draws from it pair with them one for one.
 */
export async function specBlockLines(markdown: string): Promise<SpecBlockLines[]> {
  const { spans } = await blockSpans(markdown)
  return spans
    .filter((span) => span.source.trim())
    .map(({ from, to }) => ({ firstLine: from, lastLine: to }))
}

/**
 * The link reference definitions a block's recorded Markdown holds, as written: those before it,
 * as the first block holds what precedes it, and those after it. Comark writes a block from its
 * tree, which has none of them, so an edited block keeps them through these.
 */
export async function blockDefinitions(source: string): Promise<{ before: string; after: string }> {
  let ranges: [number, number][] = []
  let tokens: BlockToken[] = []
  let body = source
  await parser({
    tokens: (captured) => {
      tokens = captured
    },
    definitions: (found) => {
      ranges = found
    },
    body: (rest) => {
      body = rest
    }
  })(source)
  // Comark's lines count from after any front matter.
  const lines = body.split('\n')
  const start = tokens.find((token) => token.level === 0 && token.map)?.map?.[0] ?? lines.length
  const written = (from: [number, number][]) =>
    from.map(([first, end]) => blockLines(lines.slice(first, end))).join('\n')
  return {
    before: written(ranges.filter(([first]) => first < start)),
    after: written(ranges.filter(([first]) => first >= start))
  }
}

/** The link reference definitions Markdown holds, as written, a line each. */
export async function markdownDefinitions(markdown: string): Promise<string> {
  let ranges: [number, number][] = []
  let body = markdown
  await parser({
    definitions: (found) => {
      ranges = found
    },
    body: (rest) => {
      body = rest
    }
  })(markdown)
  // Comark's lines count from after any front matter.
  const lines = body.split('\n')
  return ranges.map(([first, end]) => blockLines(lines.slice(first, end))).join('\n')
}

/** Blocks whose words can be links naming a definition written elsewhere in the spec. */
const LINKED_KINDS: ReadonlySet<SpecBlockKind> = new Set(['paragraph', 'heading', 'list', 'quote'])

/**
 * The tree of a block a spec recorded: Comark's of its Markdown, read with the spec's link
 * `definitions` so a reference link keeps its URL, or an empty paragraph for a paragraph with no
 * words yet, whose Markdown is empty or only link definitions.
 */
export async function recordedBlockTree(
  block: SpecBlock,
  definitions = ''
): Promise<ElementNode | null> {
  const linked = definitions && LINKED_KINDS.has(block.kind)
  const { node } = await parseSpecBlock(linked ? `${block.source}\n\n${definitions}` : block.source)
  // A paragraph with no words yet reads as no element, even with link definitions it carries.
  return node ?? (block.kind === 'paragraph' ? ['p', {}] : null)
}

/** One block's kind and Comark tree, read from the Markdown it is written as. */
export async function parseSpecBlock(source: string): Promise<ParsedSpecBlock> {
  const node = await readBack(source, await parseBlock(source))
  return { kind: specBlockKind(node), source, node }
}

/** The Markdown Comark writes for an empty to-do, read once. */
let emptyTask: Promise<string> | undefined

/**
 * The tree a block's Markdown stands for: Comark's, but for an empty to-do, which Comark writes as
 * `- [ ]` and reads back as a list holding an empty span, as a task needs words to be one.
 */
async function readBack(source: string, node: ElementNode | null): Promise<ElementNode | null> {
  emptyTask ??= blockMarkdown(emptyTaskList())
  return source.trim() === (await emptyTask) ? emptyTaskList() : node
}

/** A block's Markdown, written by Comark from its tree. */
export async function blockMarkdown(node: ElementNode): Promise<string> {
  return (await renderMarkdown({ nodes: [node] }, { components: { token: tokenReference } })).trim()
}

/**
 * A block's Markdown written from `node`, a changed form of its tree, with the link definitions its
 * recorded `source` carried, as other blocks may refer to them.
 */
export async function rewrittenBlockMarkdown(node: ElementNode, source: string): Promise<string> {
  const [markdown, { before, after }] = await Promise.all([
    blockMarkdown(node),
    blockDefinitions(source)
  ])
  return compact([before, markdown, after]).join('\n\n')
}

/** A token read from a `{colors.primary}` reference is written back as one, not as `:token{…}`. */
const tokenReference = {
  // Comark offers every element to a match, not only those of the tag it is registered for.
  match: (node: ElementNode) =>
    node[0] === SPEC_TOKEN_TAG && typeof node[1][SPEC_TOKEN_REFERENCE] === 'string',
  handler: (node: ElementNode) => referenceText(String(node[1][SPEC_TOKEN_REFERENCE]))
}
