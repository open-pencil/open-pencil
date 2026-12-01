import type { SceneNode, StyleRun } from '@open-pencil/scene-graph'
import {
  SPEC_FONT_SIZE,
  SPEC_FONT_WEIGHT,
  specHeadingFields
} from '@open-pencil/scene-graph/generated'
import type { SpecBlock, SpecBlockKind } from '@open-pencil/scene-graph/specs'

import { inlineMarkdown, markdownText, type MarkdownSource } from '#core/text/markdown'

/** Blocks whose words are a text typed into in place. */
export const SPEC_PROSE_KINDS: ReadonlySet<SpecBlockKind> = new Set([
  'heading',
  'paragraph',
  'list',
  'quote'
])

/**
 * An unchecked and a checked task as a spec's text shows them, in place of `[ ]` and `[x]`:
 * emoji, which every platform draws, where a ballot box needs a font that has one.
 */
const TASK_OPEN = '⬜'
const TASK_DONE = '✅'

const BODY = { fontSize: SPEC_FONT_SIZE, fontWeight: SPEC_FONT_WEIGHT }

/** An ATX heading's level and words, or a setext heading's, whose underline gives its level. */
function heading(source: string): { level: number; words: string } {
  const atx = /^ {0,3}(#{1,6})(?:[ \t]+|$)([\s\S]*?)(?:[ \t]+#+)?[ \t]*$/.exec(source)
  if (atx) return { level: atx[1].length, words: atx[2] }
  const lines = source.split('\n')
  const underline = lines.at(-1) ?? ''
  return { level: underline.trim().startsWith('=') ? 1 : 2, words: lines.slice(0, -1).join('\n') }
}

/** A quote's Markdown without its `>` markers. */
function unquoted(source: string): string {
  return source
    .split('\n')
    .map((line) => line.replace(/^ {0,3}> ?/, ''))
    .join('\n')
}

/** A list's Markdown with each task's box written as the mark the text shows. */
function withTaskMarks(source: string): string {
  return source.replace(
    /^(\s*(?:[-*+]|\d+[.)])\s+)\[([ xX])\](?=\s)/gm,
    (_, marker: string, box) => `${marker}${box === ' ' ? TASK_OPEN : TASK_DONE}`
  )
}

/** A code block's text: its lines without the fence, or without the indent of indented code. */
export function codeText(source: string): string {
  const lines = source.split('\n')
  const fence = /^ {0,3}(`{3,}|~{3,})/.exec(lines[0] ?? '')
  if (!fence) return lines.map((line) => line.replace(/^( {4}|\t)/, '')).join('\n')
  const closed = lines.length > 1 && (lines.at(-1) ?? '').trim().startsWith(fence[1])
  return lines.slice(1, closed ? -1 : undefined).join('\n')
}

/** The fields of the text a prose block is drawn as: its style and its words. */
export function proseFields(block: SpecBlock): Partial<SceneNode> {
  const fields = blockText(block)
  return { ...fields, styleRuns: fields.styleRuns?.map(underlinedLink) }
}

/** A link's run underlined, so a spec's links read as links; Markdown keeps only the URL. */
function underlinedLink(run: StyleRun): StyleRun {
  return run.style.hyperlink
    ? { ...run, style: { ...run.style, textDecoration: 'UNDERLINE' } }
    : run
}

function blockText(block: SpecBlock): Partial<SceneNode> {
  switch (block.kind) {
    case 'heading': {
      const { level, words } = heading(block.source)
      const style = specHeadingFields(level)
      return { ...style, ...markdownText(words, style) }
    }
    case 'quote':
      return markdownText(unquoted(block.source), BODY)
    case 'list':
      return markdownText(withTaskMarks(block.source), BODY)
    default:
      return markdownText(block.source, BODY)
  }
}

/** A line's words escaped where Markdown would read them as the start of another block. */
function escapeBlockStart(line: string): string {
  return line.replace(/^(\s*)([#>+-]|\d+[.)])(?=\s|$)/, '$1\\$2')
}

function listLines(text: MarkdownSource): string[] {
  const counters: number[] = []
  return inlineMarkdown(text).map(({ markdown, paragraph }) => {
    if (paragraph.listType === 'NONE') return escapeBlockStart(markdown)
    const level = Math.max(paragraph.indentation, 1)
    counters.length = level
    counters[level - 1] = (counters[level - 1] ?? 0) + 1
    const indent = '   '.repeat(level - 1)
    const task = markdown.startsWith(TASK_OPEN) || markdown.startsWith(TASK_DONE)
    const words = task
      ? `[${markdown.startsWith(TASK_DONE) ? 'x' : ' '}]${markdown.slice(TASK_OPEN.length)}`
      : markdown
    const marker = paragraph.listType === 'ORDERED' ? `${counters[level - 1] ?? 1}.` : '-'
    return `${indent}${marker} ${words}`
  })
}

/** A code block's Markdown with new text, in the fence and language it was written with. */
function codeSource(previous: string, text: string): string {
  const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(previous.split('\n')[0] ?? '')
  const fence = open?.[1] ?? '```'
  const longest = (text.match(/`{3,}|~{3,}/g) ?? []).reduce(
    (most, run) => Math.max(most, run.length),
    0
  )
  const safe = longest >= fence.length ? fence[0].repeat(longest + 1) : fence
  return `${safe}${open?.[2] ?? ''}\n${text}\n${safe}`
}

/**
 * The Markdown of a block drawn from its edited text: a heading at its level, a list with its
 * markers, a quote with `>`, a paragraph as its lines, and code in its fence.
 */
export function blockSource(block: SpecBlock, text: MarkdownSource): string {
  switch (block.kind) {
    case 'heading': {
      const words = inlineMarkdown(text)
        .map((line) => line.markdown)
        .join(' ')
      return `${'#'.repeat(heading(block.source).level)} ${words}`
    }
    case 'quote':
      return inlineMarkdown(text)
        .map((line) => (line.markdown ? `> ${line.markdown}` : '>'))
        .join('\n')
    case 'list':
    case 'paragraph':
      return listLines(text).join('\n')
    case 'code':
      return codeSource(block.source, text.text)
    default:
      return block.source
  }
}
