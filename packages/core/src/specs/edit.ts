import type { ElementNode } from 'comark/core'
import { compact } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { readSpecBlock, type SpecBlock } from '@open-pencil/scene-graph/specs'
import {
  paragraphCount,
  paragraphIndexAt,
  paragraphStyleAt,
  trimParagraphStyles
} from '@open-pencil/scene-graph/text'

import { TASK_OPEN } from '#core/text/markdown/read'
import { adjustRunsForDelete } from '#core/text/style-runs'

import { SPEC_PROSE_KINDS } from './blocks'
import {
  blockDefinitions,
  blockMarkdown,
  parseSpecBlock,
  recordedBlockTree,
  specBlockKind,
  type ParsedSpecBlock
} from './parse'
import { textBlock, textForBlock, type SpecTextLayer } from './text'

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
  return { layer, block, text: layer, index: spec.childIds.indexOf(layer.id) }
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

/**
 * Whether a line of a list or quote holds nothing: no words, or in a list only an open task's
 * box. A quote's box is a character it shows.
 */
export function isEmptyLine(line: string, kind: SpecBlock['kind']): boolean {
  const words = line.trim()
  return words === '' || (kind === 'list' && words === TASK_OPEN)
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
  if (caret !== length || !isEmptyLine(text.text.slice(lastLine), block.kind)) return null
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
const SHORTHAND_SOURCES: Readonly<Record<string, string>> = { '[]': '- [ ] x' }

/** Shorthand is at most this long, as `######` is. */
const MAX_SHORTHAND = 6

/**
 * A space typed after shorthand at the start of a paragraph, such as `##`, `-`, `1.`, `[]`, or
 * `>`: the paragraph becomes the block the shorthand is Markdown for, keeping the words after it.
 * Comark reads the shorthand, so whatever it reads as an empty heading, list, or quote converts.
 */
export async function shorthandSpecBlock(
  prose: ProseBlock,
  caret: number
): Promise<SpecBlockEdit | null> {
  const { block, text, index } = prose
  if (block.kind !== 'paragraph' || text.text[caret - 1] !== ' ') return null
  const shorthand = text.text.slice(0, caret - 1)
  if (!shorthand || shorthand.length > MAX_SHORTHAND || /\s/.test(shorthand)) return null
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
