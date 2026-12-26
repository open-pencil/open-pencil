import type { ElementNode, Node } from 'comark/core'
import { compact } from 'es-toolkit'

import type {
  CharacterStyleOverride,
  SceneNode,
  TextListType,
  TextParagraphStyle
} from '@open-pencil/scene-graph'
import { SPEC_CODE_FONT_FAMILY } from '@open-pencil/scene-graph/generated'
import {
  paragraphCount,
  paragraphStyleAt,
  PLAIN_PARAGRAPH,
  withListType
} from '@open-pencil/scene-graph/text'
import { appendAll } from '@open-pencil/std/arrays'

import {
  BLOCK_TAGS,
  BOLD,
  HEADING_TAGS,
  markdownParagraphs,
  ownStyle,
  paragraphsText,
  type MarkdownStyles,
  taskItem
} from '#core/text/markdown/read'
import { isMarkdownElement, markdownAttribute, markdownChildren } from '#core/text/markdown/tree'

import { tokenOf, type SpecTokenWriting } from './tokens/inline'
import { SPEC_TOKEN_REFERENCE, SPEC_TOKEN_TAG } from './tokens/reference'

type Style = CharacterStyleOverride

/** The text fields a block's Markdown sets, and reads back from. */
export type SpecText = Pick<SceneNode, 'text' | 'styleRuns' | 'textParagraphs'>

/** A text's own style, which a block's marks are relative to. */
export type SpecTextBase = Pick<SceneNode, 'fontFamily' | 'fontWeight' | 'italic'>

/** The text of a whole text layer, with its own style. */
export type SpecTextLayer = SpecText &
  SpecTextBase & {
    /** How each token is written back (`specTokenRef`); left out, as stored, one per stretch. */
    tokenRef?: (token: string) => SpecTokenWriting
  }

/** How a block reads `:token{…}`, from the graph its spec is in (`specTokenSegments`). */
export type SpecTokenReader = NonNullable<MarkdownStyles['token']>

/** A weight heavier than a block's own `weight`, which its bold words take. */
export function heavierWeight(weight: number): number {
  return weight < BOLD ? BOLD : 900
}

/**
 * How a spec's block in `weight` styles what Markdown marks: its block sets a heading's size and
 * a quote's italic, and bold is heavier than the block, so a heading's bold words show.
 */
export function specStyles(weight: number, token?: SpecTokenReader): MarkdownStyles {
  return {
    bold: (style) => ({ ...style, fontWeight: heavierWeight(weight) }),
    ...SPEC_MARK_STYLES,
    token
  }
}

const SPEC_MARK_STYLES: Omit<MarkdownStyles, 'bold'> = {
  heading: (style) => style,
  quote: (style) => style,
  code: (style) => ({ ...style, fontFamily: SPEC_CODE_FONT_FAMILY }),
  // A link is underlined, so it reads as one; its URL is kept on the characters.
  link: (style, href) => ({
    ...style,
    hyperlink: { type: 'URL', value: href },
    textDecoration: 'UNDERLINE'
  })
}

/**
 * The characters, ranges, and paragraphs a block's tree sets on a text in `base`'s style: bold,
 * italic, strikethrough, inline code in the spec's monospace face, underlined links, task boxes,
 * and lists as paragraphs.
 */
export function blockText(
  node: ElementNode,
  base: SpecTextBase,
  token?: SpecTokenReader
): SpecText {
  return paragraphsText(markdownParagraphs([node], specStyles(base.fontWeight, token)), (style) =>
    ownStyle(style, base)
  )
}

/** How a stretch of characters is marked up, relative to its text's own style. */
interface Marks {
  bold: boolean
  italic: boolean
  strike: boolean
  code: boolean
  link: string | null
  /** The variable or reference the characters show as a token (`tokenOf`). */
  token: string | null
}

function marksOf(style: Style, text: SpecTextLayer): Marks {
  const code =
    (style.fontFamily ?? text.fontFamily) === SPEC_CODE_FONT_FAMILY &&
    text.fontFamily !== SPEC_CODE_FONT_FAMILY
  return {
    // Bold is heavier than the text's own weight, so a semibold heading keeps its bold words.
    bold: (style.fontWeight ?? text.fontWeight) > text.fontWeight,
    italic: (style.italic ?? text.italic) && !text.italic,
    strike: style.textDecoration === 'STRIKETHROUGH',
    code,
    link: style.hyperlink?.type === 'URL' ? style.hyperlink.value : null,
    token: tokenOf(style)
  }
}

function sameMarks(a: Marks, b: Marks): boolean {
  return (
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.strike === b.strike &&
    a.code === b.code &&
    a.link === b.link &&
    a.token === b.token
  )
}

/**
 * Characters with their marks as Comark's nodes. Spaces at a mark's edges stay outside it, as
 * Markdown closes no emphasis after a space and would drop them.
 */
function marked(text: string, marks: Marks): Node[] {
  const plain = !marks.code && !marks.italic && !marks.bold && !marks.strike && !marks.link
  const words = text.trim()
  if (plain || !words) return [text]
  const before = text.slice(0, text.length - text.trimStart().length)
  const after = text.slice(text.trimEnd().length)
  return compact([before, wrapped(marks.code ? ['code', {}, words] : words, marks), after])
}

/** `node` inside the emphasis, strikethrough, and link its characters are marked with. */
function wrapped(node: Node, marks: Marks): Node {
  let result = node
  if (marks.italic) result = ['em', {}, result]
  if (marks.bold) result = ['strong', {}, result]
  if (marks.strike) result = ['del', {}, result]
  if (marks.link) result = ['a', { href: marks.link }, result]
  return result
}

/**
 * Writes a line's stretches, each token once per occurrence: an occurrence draws `shows`, so a
 * stretch of two adjacent occurrences writes two tokens, and words typed inside one are written
 * after it, its other part being the same token.
 */
function tokenLine(tokenRef: (token: string) => SpecTokenWriting) {
  const nodes: Node[] = []
  /** The token an occurrence of which is drawn only in part so far, and that part. */
  let open: { token: string; seen: string } | null = null
  function add(text: string, marks: Marks) {
    const token = marks.token
    if (!token) {
      appendAll(nodes, marked(text, marks))
      return
    }
    const { name, shows, reference } = tokenRef(token)
    let rest = text
    if (open?.token === token && shows.startsWith(open.seen + rest)) {
      open.seen += rest
      if (open.seen === shows) open = null
      return
    }
    open = null
    while (rest) {
      const attributes = reference ? { [SPEC_TOKEN_REFERENCE]: reference } : { name }
      nodes.push(wrapped([SPEC_TOKEN_TAG, attributes], marks))
      if (shows && rest.startsWith(shows)) {
        rest = rest.slice(shows.length)
        continue
      }
      if (shows.startsWith(rest)) open = { token, seen: rest }
      break
    }
  }
  return { nodes, add }
}

/** Each line of a text as inline nodes, with its paragraph's style. */
function textLines(text: SpecTextLayer): { nodes: Node[]; paragraph: TextParagraphStyle }[] {
  const tokenRef = text.tokenRef ?? ((token: string) => ({ name: token, shows: '' }))
  const styles: Style[] = Array.from({ length: text.text.length }, () => ({}))
  for (const run of text.styleRuns) {
    for (let index = run.start; index < Math.min(run.start + run.length, styles.length); index++)
      styles[index] = run.style
  }
  let start = 0
  return text.text.split('\n').map((line, index) => {
    const written = tokenLine(tokenRef)
    let from = 0
    for (let offset = 1; offset <= line.length; offset++) {
      const previous = marksOf(styles[start + offset - 1] ?? {}, text)
      if (offset < line.length && sameMarks(previous, marksOf(styles[start + offset] ?? {}, text)))
        continue
      written.add(line.slice(from, offset), previous)
      from = offset
    }
    start += line.length + 1
    return { nodes: written.nodes, paragraph: text.textParagraphs[index] ?? PLAIN_PARAGRAPH }
  })
}

/** Lines joined as one run of inline content, each break kept as `separator`. */
function joined(lines: readonly { nodes: Node[] }[], separator: string): Node[] {
  return lines.flatMap((line, index) => (index > 0 ? [separator, ...line.nodes] : line.nodes))
}

/** The class Comark gives a to-do list, and its items, which its writer reads a checkbox by. */
export const TASK_LIST_CLASS = 'contains-task-list'
const TASK_LIST = { class: TASK_LIST_CLASS }
const TASK_ITEM = { class: 'task-list-item' }

/** A list item; a checklist item starts with Comark's checkbox, ticked as it is. */
function listItem(nodes: Node[], paragraph: TextParagraphStyle): ElementNode {
  if (paragraph.listType !== 'CHECKLIST') return ['li', {}, ...nodes]
  const checkbox: ElementNode = [
    'input',
    {
      class: 'task-list-item-checkbox',
      type: 'checkbox',
      ':disabled': 'true',
      ...(paragraph.checked ? { ':checked': 'true' } : {})
    }
  ]
  return ['li', { ...TASK_ITEM }, checkbox, ...(nodes.length > 0 ? [' ', ...nodes] : [])]
}

function listElement(paragraph: TextParagraphStyle): ElementNode {
  return [listTag(paragraph), {}]
}

/** A to-do with no words yet, as a list of one unchecked task. */
export function emptyTaskList(): ElementNode {
  return ['ul', { ...TASK_LIST }, listItem([], { listType: 'CHECKLIST', indentation: 1 })]
}

/** A list's items, nested by their levels, as Comark's tree. */
function listTag(paragraph: TextParagraphStyle): string {
  return paragraph.listType === 'ORDERED' ? 'ol' : 'ul'
}

/** A list item's words as a paragraph of their own, as an item holding several paragraphs does. */
function asParagraph(item: ElementNode): void {
  const words = markdownChildren(item).filter(
    (child) => !isMarkdownElement(child) || !BLOCK_TAGS.has(child[0])
  )
  if (words.length === 0) return
  item.splice(2, words.length, ['p', {}, ...words])
}

/**
 * A list's items as Comark's tree: nested by their levels, a change of list type at one level
 * starting a list beside the last, and a paragraph that is no item kept in the item before it.
 */
function listTree(
  lines: readonly { nodes: Node[]; paragraph: TextParagraphStyle }[],
  original: ElementNode
): ElementNode {
  const root = listElement(lines[0]?.paragraph ?? PLAIN_PARAGRAPH)
  // An ordered list keeps the number it started at.
  const start = markdownAttribute(original, 'start')
  if (root[0] === 'ol' && original[0] === 'ol' && start) root[1].start = start
  const stack: { list: ElementNode; level: number; owner: ElementNode | null }[] = [
    { list: root, level: 1, owner: null }
  ]
  for (const { nodes, paragraph } of lines) {
    const current = () => stack.at(-1) ?? stack[0]
    const last = markdownChildren(current().list).at(-1)
    if (paragraph.listType === 'NONE' && isMarkdownElement(last)) {
      asParagraph(last)
      last.push(['p', {}, ...nodes])
      continue
    }
    const level = Math.max(paragraph.indentation, 1)
    while (stack.length > 1 && current().level > level) stack.pop()
    const top = current()
    if (level > top.level) {
      const parent = markdownChildren(top.list).at(-1)
      const owner: ElementNode = isMarkdownElement(parent) ? parent : ['li', {}]
      if (!isMarkdownElement(parent)) top.list.push(owner)
      const nested = listElement(paragraph)
      owner.push(nested)
      stack.push({ list: nested, level, owner })
    } else if (top.owner && top.list[0] !== listTag(paragraph)) {
      // Another kind of list at the same level is a list of its own beside it.
      const sibling = listElement(paragraph)
      top.owner.push(sibling)
      stack[stack.length - 1] = { ...top, list: sibling }
    }
    const list = current().list
    if (paragraph.listType === 'CHECKLIST') Object.assign(list[1], TASK_LIST)
    list.push(listItem(nodes, paragraph))
  }
  return root
}

/**
 * The tree a block's edited text writes back, the inverse of {@link blockText}: a heading at the
 * level `original` had, a paragraph's lines, a quote, or a list's nested items with their task
 * boxes. Comark writes the Markdown from it.
 */
export function textBlock(text: SpecTextLayer, original: ElementNode): ElementNode {
  const lines = textLines(text)
  const [tag] = original
  if (tag === 'ul' || tag === 'ol') return listTree(lines, original)
  if (tag === 'blockquote') return quoteTree(lines, original)
  if (HEADING_TAGS.has(tag)) return [tag, {}, ...joined(lines, ' ')]
  return ['p', {}, ...joined(lines, '\n')]
}

/** Whether a list, or a list inside a quote, was written with task boxes. */
function isTaskList(node: ElementNode): boolean {
  if (node[1].class === TASK_LIST.class) return true
  return markdownChildren(node).some((child) => isMarkdownElement(child) && isTaskList(child))
}

/** A line of a text as inline nodes, with its paragraph's style. */
type TextLine = { nodes: Node[]; paragraph: TextParagraphStyle }

/**
 * A quote's tree: its words as one paragraph when it held only words, or its paragraphs and
 * lists as blocks of their own when it held blocks, as a quoted list does.
 */
function quoteTree(lines: readonly TextLine[], original: ElementNode): ElementNode {
  const heldBlocks = markdownChildren(original).some(
    (child) => isMarkdownElement(child) && BLOCK_TAGS.has(child[0])
  )
  if (!heldBlocks) return ['blockquote', {}, ...joined(lines, '\n')]
  const quote: ElementNode = ['blockquote', {}]
  let run: TextLine[] = []
  const flush = () => {
    if (run.length > 0) quote.push(listTree(run, original))
    run = []
  }
  for (const line of lines) {
    if (line.paragraph.listType !== 'NONE') {
      // A top-level item of another kind starts a list of its own, as the quote held it.
      const first = run.at(0)
      if (
        first &&
        line.paragraph.indentation <= 1 &&
        line.paragraph.listType !== first.paragraph.listType
      )
        flush()
      run.push(line)
      continue
    }
    flush()
    quote.push(['p', {}, ...line.nodes])
  }
  flush()
  return quote
}

/** The list type an empty list's items take: numbered, checklist, or bulleted. */
function emptyListType(empty: ElementNode): TextListType {
  if (empty[0] === 'ol') return 'ORDERED'
  return isTaskList(empty) ? 'CHECKLIST' : 'UNORDERED'
}

/**
 * Text moved into an empty block of another kind, as typed shorthand turns a paragraph into one:
 * into an empty list each line becomes an item of its type, a to-do list's with its box open.
 */
export function textForBlock(text: SpecTextLayer, empty: ElementNode): SpecTextLayer {
  const [tag] = empty
  if (tag !== 'ul' && tag !== 'ol') return text
  const listType = emptyListType(empty)
  // `[x]` shorthand ticks the item it starts, not the lines its words break onto.
  const first = markdownChildren(empty).find(isMarkdownElement)
  const ticked =
    listType === 'CHECKLIST' && first !== undefined && taskItem(first)?.checked === true
  return {
    ...text,
    textParagraphs: Array.from({ length: paragraphCount(text.text) }, (_, index) => {
      const listed = withListType(paragraphStyleAt(text.textParagraphs, index), listType)
      return ticked && index === 0 ? { ...listed, checked: true } : listed
    })
  }
}

/** A code block's tree with new text, in the language it was written in. */
export function codeBlock(text: string, original: ElementNode): ElementNode {
  const language = markdownAttribute(original, 'language')
  return ['pre', language ? { language } : {}, ['code', {}, text]]
}
