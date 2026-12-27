import type { ElementNode } from 'comark/core'
import { compact } from 'es-toolkit'

import type { CharacterStyleOverride, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { readSpecBlock, type SpecBlock } from '@open-pencil/scene-graph/specs'
import {
  paragraphCount,
  paragraphIndexAt,
  paragraphStyleAt,
  trimParagraphStyles
} from '@open-pencil/scene-graph/text'

import { HEADING_TAGS, markdownParagraphs } from '#core/text/markdown/read'
import { isMarkdownElement, markdownChildren } from '#core/text/markdown/tree'
import { adjustRunsForDelete, applyStyleToRange, getStyleAt } from '#core/text/style-runs'

import { SPEC_PROSE_KINDS } from './blocks'
import {
  blockDefinitions,
  blockMarkdown,
  parseSpecBlock,
  recordedBlockTree,
  SPEC_INSTANCE_COMPONENT,
  specBlockKind,
  type ParsedSpecBlock
} from './parse'
import {
  codeBlock,
  emptyTaskList,
  specStyles,
  TASK_LIST_CLASS,
  textBlock,
  textForBlock,
  type SpecTextLayer
} from './text'
import { SPEC_TOKEN_FIELD, specTokenRef, TOKEN_SWATCH } from './tokens/inline'
import { SPEC_TOKENS_COMPONENT } from './tokens/table'

/**
 * A run of a spec's blocks replaced by others, and where typing goes on: in `blocks[focus]`,
 * `tail` characters before the end of its text.
 */
export interface SpecBlockEdit {
  /** The index of the first block replaced. */
  index: number
  /** How many blocks are replaced. */
  count: number
  blocks: ParsedSpecBlock[]
  focus: { block: number; tail: number } | null
}

/** A prose block of a spec, with the text typed into it and the tree it was recorded as. */
export interface ProseBlock {
  layer: SceneNode
  block: SpecBlock
  text: SpecTextLayer
  index: number
}

/** The prose block a layer of a spec draws, and the text typed into it; null for any other. */
export function proseBlock(graph: SceneGraph, layer: SceneNode): ProseBlock | null {
  const block = readSpecBlock(layer)
  if (!block || !SPEC_PROSE_KINDS.has(block.kind) || layer.type !== 'TEXT') return null
  const spec = layer.parentId ? graph.getNode(layer.parentId) : undefined
  if (spec?.type !== 'SPEC') return null
  const text = { ...layer, tokenRef: specTokenRef(graph, spec.id) }
  return { layer, block, text, index: spec.childIds.indexOf(layer.id) }
}

/** Characters `from` to `to` of a text, with their styles and the styles of their lines. */
function sliceText(text: SpecTextLayer, from: number, to: number): SpecTextLayer {
  const length = text.text.length
  const runs = adjustRunsForDelete(adjustRunsForDelete(text.styleRuns, to, length - to), 0, from)
  const sliced = text.text.slice(from, to)
  const first = paragraphIndexAt(text.text, from)
  const count = paragraphCount(sliced)
  return {
    ...text,
    text: sliced,
    styleRuns: runs,
    textParagraphs: trimParagraphStyles(
      Array.from({ length: count }, (_, index) =>
        paragraphStyleAt(text.textParagraphs, first + index)
      ),
      count
    )
  }
}

/** `next` written after `text`, its first line joining the last line of `text`. */
function joinText(text: SpecTextLayer, next: SpecTextLayer): SpecTextLayer {
  const count = paragraphCount(text.text)
  const nextCount = paragraphCount(next.text)
  const joined = text.text + next.text
  return {
    ...text,
    text: joined,
    styleRuns: [
      ...text.styleRuns,
      ...next.styleRuns.map((run) => ({ ...run, start: run.start + text.text.length }))
    ],
    textParagraphs: trimParagraphStyles(
      [
        ...Array.from({ length: count }, (_, index) =>
          paragraphStyleAt(text.textParagraphs, index)
        ),
        ...Array.from({ length: nextCount - 1 }, (_, index) =>
          paragraphStyleAt(next.textParagraphs, index + 1)
        )
      ],
      paragraphCount(joined)
    )
  }
}

/** A block of `tree`, written by Comark, with the link definitions `around` holds kept. */
async function written(
  tree: ElementNode,
  around: { before?: string; after?: string } = {}
): Promise<ParsedSpecBlock> {
  const markdown = await blockMarkdown(tree)
  const source = compact([around.before, markdown, around.after]).join('\n\n')
  return { kind: specBlockKind(tree), source, node: tree }
}

const EMPTY_PARAGRAPH: ElementNode = ['p', {}]

/** Whether a line of a list or quote holds no words; a checklist item's box is drawn, not typed. */
export function isEmptyLine(line: string): boolean {
  return line.trim() === ''
}

/** The last line of a text, from the character after its last line break. */
export function lastLineStart(text: string): number {
  return text.lastIndexOf('\n') + 1
}

/**
 * Enter at `caret` in a prose block, with nothing selected. A paragraph or heading splits there,
 * the part after a heading a paragraph; a paragraph holding only a code fence, such as
 * ```` ```ts ````, becomes an empty code block. On the empty last line of a list or quote, the
 * line leaves it as a new paragraph. Anything else is the text editor's: a new line, or a new
 * list item.
 */
export async function splitSpecBlock(
  prose: ProseBlock,
  caret: number
): Promise<SpecBlockEdit | null> {
  const { block, text, index } = prose
  const length = text.text.length
  const definitions = await blockDefinitions(block.source)
  if (block.kind === 'paragraph' && !text.text.includes('\n')) {
    const fence = await parseSpecBlock(text.text)
    if (fence.kind === 'code' && fence.node) {
      const code = await written(fence.node, definitions)
      return { index, count: 1, blocks: [code], focus: { block: 0, tail: 0 } }
    }
  }
  const original = await recordedBlockTree(block)
  if (!original) return null
  if (block.kind === 'paragraph' || block.kind === 'heading') {
    const after = sliceText(text, caret, length)
    const blocks = [
      await written(textBlock(sliceText(text, 0, caret), original), {
        before: definitions.before
      }),
      await written(textBlock(after, block.kind === 'heading' ? EMPTY_PARAGRAPH : original), {
        after: definitions.after
      })
    ]
    return { index, count: 1, blocks, focus: { block: 1, tail: after.text.length } }
  }
  // An empty last line of a list or quote leaves it, an open task's box going with it.
  const lastLine = lastLineStart(text.text)
  if (caret !== length || !isEmptyLine(text.text.slice(lastLine))) return null
  if (lastLine === 0) {
    // The whole block becomes the paragraph, with every definition it carried.
    const paragraph = await written(EMPTY_PARAGRAPH, definitions)
    return { index, count: 1, blocks: [paragraph], focus: { block: 0, tail: 0 } }
  }
  const paragraph = await written(EMPTY_PARAGRAPH, { after: definitions.after })
  const kept = await written(textBlock(sliceText(text, 0, lastLine - 1), original), {
    before: definitions.before
  })
  return { index, count: 1, blocks: [kept, paragraph], focus: { block: 1, tail: 0 } }
}

/**
 * Backspace at the start of a prose block, with nothing selected: its text joins the end of the
 * prose block before it, which keeps its kind. An empty block after one of another kind, such as
 * an instance, goes, and typing goes on at the end of the prose block before that, if any.
 */
export async function joinSpecBlock(
  graph: SceneGraph,
  prose: ProseBlock,
  previous: SceneNode | undefined
): Promise<SpecBlockEdit | null> {
  const before = previous ? proseBlock(graph, previous) : null
  if (before) {
    const original = await recordedBlockTree(before.block)
    if (!original) return null
    const [first, second] = await Promise.all([
      blockDefinitions(before.block.source),
      blockDefinitions(prose.block.source)
    ])
    const joined = await written(textBlock(joinText(before.text, prose.text), original), {
      before: first.before,
      after: compact([first.after, second.before, second.after]).join('\n')
    })
    return {
      index: before.index,
      count: 2,
      blocks: [joined],
      focus: { block: 0, tail: prose.text.text.length }
    }
  }
  if (prose.text.text !== '') return null
  return { index: prose.index, count: 1, blocks: [], focus: null }
}

/** Figma's shorthand that is not Markdown of its own: `[]` starts a to-do, as `- [ ]` does. */
const SHORTHAND_SOURCES: Readonly<Record<string, string>> = {
  '[]': '- [ ] x',
  '[ ]': '- [ ] x',
  '[x]': '- [x] x'
}

/** Shorthand is at most this long, as `######` is. */
const MAX_SHORTHAND = 6

/**
 * A space typed after shorthand at the start of a paragraph, such as `##`, `-`, `1.`, `[]`,
 * `[ ]`, `[x]`, or `>`: the paragraph becomes the block the shorthand is Markdown for, keeping the words after it.
 * Comark reads the shorthand, so whatever it reads as an empty heading, list, or quote converts.
 */
export async function shorthandSpecBlock(
  prose: ProseBlock,
  caret: number
): Promise<SpecBlockEdit | null> {
  const { block, text, index } = prose
  if (block.kind !== 'paragraph' || text.text[caret - 1] !== ' ') return null
  const shorthand = text.text.slice(0, caret - 1)
  if (!shorthand || shorthand.length > MAX_SHORTHAND) return null
  // FigJam's `[ ] ` is the one shorthand with a space of its own.
  if (!(shorthand in SHORTHAND_SOURCES) && /\s/.test(shorthand)) return null
  const parsed = await parseSpecBlock(SHORTHAND_SOURCES[shorthand] ?? shorthand)
  if (!parsed.node || !['heading', 'list', 'quote'].includes(parsed.kind)) return null
  const rest = sliceText(text, caret, text.text.length)
  const tree = textBlock(textForBlock(rest, parsed.node), parsed.node)
  const definitions = await blockDefinitions(block.source)
  return {
    index,
    count: 1,
    blocks: [await written(tree, definitions)],
    focus: { block: 0, tail: rest.text.length }
  }
}

/** The characters inline Markdown marks words with: emphasis, strikethrough, and code. */
const MARK_CHARACTERS: ReadonlySet<string> = new Set(['*', '_', '~', '`'])

/** The elements typed inline Markdown turns into styles. */
const MARK_TAGS: ReadonlySet<string> = new Set(['strong', 'em', 'del', 'code'])

/** Inline Markdown typed into a block, closed at the caret: its text changes and where it ends. */
export interface TypedMark {
  changes: Pick<SceneNode, 'text' | 'styleRuns'>
  /** The caret after it, once its delimiters are gone. */
  caret: number
  /** The style typing goes on in after it: the style its words had before they were marked. */
  typingStyle: CharacterStyleOverride
}

/**
 * Inline Markdown a typed delimiter closes at `caret`, such as the last `*` of `**bold**` or the
 * last backtick of `` `code` ``: its words take the style the mark gives them, and its delimiters
 * go, as FigJam converts typed Markdown. The opening delimiter is the same run on the same line,
 * and Comark, reading the line, decides whether the span between them is a mark. Null when the typed character
 * closes none.
 */
export async function typedMark(text: SpecTextLayer, caret: number): Promise<TypedMark | null> {
  const value = text.text
  const character = value[caret - 1]
  if (!character || !MARK_CHARACTERS.has(character)) return null
  let size = 0
  while (value[caret - 1 - size] === character) size++
  const delimiter = character.repeat(size)
  const close = caret - size
  const open = value.lastIndexOf(delimiter, close - 1)
  const lineStart = value.lastIndexOf('\n', caret - 1) + 1
  if (open < lineStart || open + size >= close) return null
  // The opening run is exactly as long, so `**` closes `**` and not the last `*` of it.
  if (value[open - 1] === character || value[open + size] === character) return null
  // Comark reads the line up to the caret, so a delimiter inside a word, as in `snake_case_`,
  // is no mark; the mark is what the line ends with.
  const parsed = await parseSpecBlock(value.slice(lineStart, caret))
  const mark = parsed.node?.[0] === 'p' ? markdownChildren(parsed.node).at(-1) : undefined
  if (!isMarkdownElement(mark) || !MARK_TAGS.has(mark[0])) return null
  const words = value.slice(open + size, close)
  const segment = markdownParagraphs([['p', {}, mark]], specStyles(text.fontWeight))
    .at(0)
    ?.segments.at(0)
  if (!segment || segment.text !== words) return null
  const length = value.length
  // The closing delimiter goes first, so the opening one keeps its place.
  const runs = adjustRunsForDelete(adjustRunsForDelete(text.styleRuns, close, size), open, size)
  const textAfter = value.slice(0, open) + words + value.slice(caret)
  return {
    changes: {
      text: textAfter,
      styleRuns: applyStyleToRange(
        runs,
        open,
        open + words.length,
        segment.style,
        length - 2 * size
      )
    },
    caret: caret - 2 * size,
    typingStyle: open > 0 ? getStyleAt(text.styleRuns, open - 1) : {}
  }
}

/** What a spec block can be turned into, as its Design panel offers it. */
export const SPEC_BLOCK_TYPES = [
  'paragraph',
  'heading1',
  'heading2',
  'heading3',
  'bulleted',
  'numbered',
  'todo',
  'quote',
  'code'
] as const

export type SpecBlockType = (typeof SPEC_BLOCK_TYPES)[number]

/** The Markdown of an empty block of each type, which Comark reads for its tree. */
const EMPTY_SOURCES: Readonly<Record<SpecBlockType, string>> = {
  paragraph: '',
  heading1: '#',
  heading2: '##',
  heading3: '###',
  bulleted: '-',
  numbered: '1.',
  todo: '- [ ] x',
  quote: '>',
  code: '```'
}

/** The tree of an empty block of `type`, as Comark reads its Markdown. */
async function emptyBlock(type: SpecBlockType): Promise<ElementNode> {
  if (type === 'paragraph') return ['p', {}]
  if (type === 'todo') return emptyTaskList()
  const { node } = await parseSpecBlock(EMPTY_SOURCES[type])
  if (!node) throw new Error(`Comark reads no ${type} block`)
  return node
}

/** The type each heading level is offered as; deeper headings are the third level's. */
const HEADING_TYPES: Readonly<Partial<Record<number, SpecBlockType>>> = {
  1: 'heading1',
  2: 'heading2'
}

/** The type of a block as its recorded tree has it; null for one no type stands for. */
export async function specBlockType(block: SpecBlock): Promise<SpecBlockType | null> {
  const node = await recordedBlockTree(block)
  if (!node) return null
  const [tag] = node
  const level = HEADING_TAGS.get(tag)
  if (level !== undefined) return HEADING_TYPES[level] ?? 'heading3'
  if (tag === 'ul') return node[1].class === TASK_LIST_CLASS ? 'todo' : 'bulleted'
  if (tag === 'ol') return 'numbered'
  if (tag === 'blockquote') return 'quote'
  if (tag === 'pre') return 'code'
  return tag === 'p' ? 'paragraph' : null
}

/**
 * A prose or code block turned into a block of `type`, keeping its words and, between prose
 * blocks, their marks: lines become a list's items, a to-do list's boxes go when it becomes
 * anything else, and code keeps only its characters. Typing goes on `tail` characters before the
 * end, where it was.
 */
export async function turnSpecBlockInto(
  block: SpecBlock,
  text: SpecTextLayer,
  index: number,
  tail: number,
  type: SpecBlockType
): Promise<SpecBlockEdit | null> {
  const original = await recordedBlockTree(block)
  if (!original) return null
  const target = await emptyBlock(type)
  const definitions = await blockDefinitions(block.source)
  const words = text
  if (type === 'code') {
    const code = await written(codeBlock(words.text, target), definitions)
    return { index, count: 1, blocks: [code], focus: { block: 0, tail: 0 } }
  }
  // Code's characters carry none of the block's marks, so they become plain words.
  const prose = block.kind === 'code' ? { ...words, styleRuns: [], textParagraphs: [] } : words
  const tree = textBlock(textForBlock(prose, target), target)
  return {
    index,
    count: 1,
    blocks: [await written(tree, definitions)],
    focus: { block: 0, tail: Math.min(tail, prose.text.length) }
  }
}

/** What the `/` menu inserts: a block of a type, a divider, or an instance of a component. */
export type SpecInsertion =
  | { kind: 'block'; type: SpecBlockType }
  | { kind: 'rule' }
  | { kind: 'instance'; of: string }
  | { kind: 'tokens'; collection: string }
  | { kind: 'token'; variableId: string }

/** The tree of a block the `/` menu inserts after the words: a divider, an instance, or a table. */
function insertedTree(
  insertion: Exclude<SpecInsertion, { kind: 'block' } | { kind: 'token' }>
): ElementNode {
  if (insertion.kind === 'rule') return ['hr', {}]
  if (insertion.kind === 'instance') return [SPEC_INSTANCE_COMPONENT, { component: insertion.of }]
  return [SPEC_TOKENS_COMPONENT, { collection: insertion.collection }]
}

/**
 * A token typed in place of the `/` and what follows it: a character bound to the variable, which
 * the block writes as `:token{…}` and draws again as the variable's value, the caret after it.
 */
async function insertedToken(
  prose: ProseBlock,
  slash: number,
  caret: number,
  variableId: string
): Promise<SpecBlockEdit | null> {
  const { block, text, index } = prose
  const original = await recordedBlockTree(block)
  if (!original) return null
  const after = sliceText(text, caret, text.text.length)
  const token: SpecTextLayer = {
    ...text,
    text: TOKEN_SWATCH,
    styleRuns: [
      { start: 0, length: 1, style: { boundVariables: { [SPEC_TOKEN_FIELD]: variableId } } }
    ],
    textParagraphs: []
  }
  const tree = textBlock(joinText(joinText(sliceText(text, 0, slash), token), after), original)
  const edited = await written(tree, await blockDefinitions(block.source))
  return { index, count: 1, blocks: [edited], focus: { block: 0, tail: after.text.length } }
}

/**
 * A pick from the `/` menu, typed from `slash` to `caret` in a prose block: the `/` and what
 * follows it go, and the block, left empty, becomes the pick, or the pick follows it. Typing goes
 * on in the block picked, or after a divider or instance in a new paragraph.
 */
export async function insertSpecBlock(
  prose: ProseBlock,
  slash: number,
  caret: number,
  insertion: SpecInsertion
): Promise<SpecBlockEdit | null> {
  if (insertion.kind === 'token') return insertedToken(prose, slash, caret, insertion.variableId)
  const { block, text, index } = prose
  const rest = joinText(sliceText(text, 0, slash), sliceText(text, caret, text.text.length))
  const original = await recordedBlockTree(block)
  if (!original) return null
  // A block with no words left, an open task's box aside, is the one the pick replaces.
  const empty = rest.text === ''
  if (empty && insertion.kind === 'block')
    return turnSpecBlockInto(block, rest, index, 0, insertion.type)
  const definitions = await blockDefinitions(block.source)
  const inserted =
    insertion.kind === 'block' ? await emptyBlock(insertion.type) : insertedTree(insertion)
  // Words around the `/` stay in the block, which keeps its kind.
  const trees = compact([
    empty ? null : textBlock(rest, original),
    inserted,
    insertion.kind === 'block' ? null : EMPTY_PARAGRAPH
  ])
  const blocks = await Promise.all(
    trees.map((tree, at, all) =>
      written(tree, {
        before: at === 0 ? definitions.before : undefined,
        after: at === all.length - 1 ? definitions.after : undefined
      })
    )
  )
  return { index, count: 1, blocks, focus: { block: blocks.length - 1, tail: 0 } }
}
