import type { ComarkPlugin, ElementNode } from 'comark/core'
import { createMarkdownParser } from 'comark/core'
import attributes from 'comark/plugins/attributes'
import components from 'comark/plugins/components'
import taskList from 'comark/plugins/task-list'
import * as v from 'valibot'

import type { SpecBlock, SpecBlockKind } from '@open-pencil/scene-graph/specs'

/** The fields of a Markdown token a block is read from. */
interface BlockToken {
  type: string
  tag: string
  level: number
  nesting: number
  map: [number, number] | null
  children: BlockToken[] | null
}

/** The component name an `::instance` block is written with. */
export const SPEC_INSTANCE_COMPONENT = 'instance'

const BLOCK_KINDS: Readonly<Record<string, SpecBlockKind>> = {
  heading_open: 'heading',
  paragraph_open: 'paragraph',
  bullet_list_open: 'list',
  ordered_list_open: 'list',
  blockquote_open: 'quote',
  fence: 'code',
  code_block: 'code',
  hr: 'rule'
}

function blockKind(token: BlockToken, next: BlockToken | undefined): SpecBlockKind {
  if (token.type === 'mdc_block_open' && token.tag === SPEC_INSTANCE_COMPONENT) return 'instance'
  const kind = BLOCK_KINDS[token.type] ?? 'raw'
  // A paragraph of nothing but an image has no words to edit; it is kept as written.
  const inline = next?.type === 'inline' ? (next.children ?? []) : []
  if (kind === 'paragraph' && inline.length > 0 && inline.every((child) => child.type === 'image'))
    return 'raw'
  return kind
}

/** A parser of the Markdown a spec is written in, which hands `capture` the tokens it read. */
function parser(capture?: (tokens: BlockToken[]) => void) {
  const plugins: ComarkPlugin[] = [components(), attributes(), taskList()]
  if (capture)
    plugins.push({
      name: 'open-pencil-spec-blocks',
      post: (state) => capture(state.tokens)
    })
  return createMarkdownParser({ plugins })
}

/**
 * The blocks of a spec's Markdown, each with the lines it was written on: a block runs from its
 * first line to the line before the next block, so a component's closing `::` stays with it,
 * and blank lines between blocks are left out.
 */
export async function parseSpecBlocks(markdown: string): Promise<SpecBlock[]> {
  let tokens: BlockToken[] = []
  await parser((captured) => {
    tokens = captured
  })(markdown)
  const lines = markdown.split('\n')
  const starts = tokens.flatMap((token, index) =>
    token.level === 0 && token.nesting !== -1 && token.map ? [{ token, index }] : []
  )
  return starts.flatMap(({ token, index }, order) => {
    const from = token.map?.[0] ?? 0
    const to = starts[order + 1]?.token.map?.[0] ?? lines.length
    const source = lines.slice(from, to).join('\n').trim()
    return source ? [{ kind: blockKind(token, tokens[index + 1]), source }] : []
  })
}

/** The attributes an `::instance` block is written with, as strings or the values `:name` gives. */
export async function parseInstanceAttributes(source: string): Promise<Record<string, unknown>> {
  const parsed = await parser()(source)
  const node = parsed.nodes.find(
    (candidate): candidate is ElementNode =>
      Array.isArray(candidate) && candidate[0] === SPEC_INSTANCE_COMPONENT
  )
  return node ? componentAttributes(node) : {}
}

/** An element's attributes with `:name` ones read as JSON, as Comark passes them to components. */
function componentAttributes(node: ElementNode): Record<string, unknown> {
  const attributes: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(node[1])) {
    if (name.startsWith(':') && typeof value === 'string') {
      attributes[name.slice(1)] = jsonValue(value)
    } else {
      attributes[name] = value
    }
  }
  return attributes
}

const jsonSchema = v.pipe(v.string(), v.parseJson())

function jsonValue(text: string): unknown {
  const parsed = v.safeParse(jsonSchema, text)
  return parsed.success ? parsed.output : text
}
