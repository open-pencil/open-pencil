import type { ElementNode, Node } from 'comark/core'

import type {
  CharacterStyleOverride,
  SceneNode,
  TextParagraphStyle
} from '@open-pencil/scene-graph'
import { SPEC_CODE_FONT_FAMILY } from '@open-pencil/scene-graph/generated'
import {
  MAX_LIST_INDENTATION,
  paragraphCount,
  paragraphStyleAt,
  PLAIN_PARAGRAPH,
  withListType
} from '@open-pencil/scene-graph/text'
import { appendAll } from '@open-pencil/std/arrays'

import { paragraphsText, splitBreaks, type Paragraph, type Segment } from '#core/text/markdown'

import { childrenOf, isElement } from './parse'

type Style = CharacterStyleOverride

/** The text fields a block's Markdown sets, and reads back from. */
export type SpecText = Pick<SceneNode, 'text' | 'styleRuns' | 'textParagraphs'>

/** A text's own style, which a block's marks are relative to. */
export type SpecTextBase = Pick<SceneNode, 'fontFamily' | 'fontWeight' | 'italic'>

/** The text of a whole text layer, with its own style. */
export type SpecTextLayer = SpecText & SpecTextBase

const BOLD = 700

/**
 * An unchecked and a checked task as a spec's text shows them, where Markdown writes `[ ]` and
 * `[x]`: emoji, which every platform draws.
 */
const TASK_OPEN = '⬜'
const TASK_DONE = '✅'

const BLOCK_TAGS = new Set(['p', 'ul', 'ol', 'blockquote', 'pre'])
export const HEADING_TAGS: ReadonlyMap<string, number> = new Map([
  ['h1', 1],
  ['h2', 2],
  ['h3', 3],
  ['h4', 4],
  ['h5', 5],
  ['h6', 6]
])

function attribute(node: ElementNode, name: string): string | undefined {
  const value = node[1][name]
  return typeof value === 'string' ? value : undefined
}

function isChecked(node: ElementNode): boolean {
  return node[1][':checked'] === 'true' || node[1].checked === true
}

/** Inline nodes as styled segments: emphasis, code, and links as Comark reads them. */
function inline(nodes: readonly Node[], style: Style): Segment[] {
  return nodes.flatMap((node): Segment[] => {
    if (typeof node === 'string') return [{ text: node, style }]
    if (!isElement(node)) return []
    const children = childrenOf(node)
    switch (node[0]) {
      case 'strong':
      case 'b':
        return inline(children, { ...style, fontWeight: BOLD })
      case 'em':
      case 'i':
        return inline(children, { ...style, italic: true })
      case 'del':
      case 's':
        return inline(children, { ...style, textDecoration: 'STRIKETHROUGH' })
      case 'code':
        return inline(children, { ...style, fontFamily: SPEC_CODE_FONT_FAMILY })
      case 'a': {
        const href = attribute(node, 'href')
        // A link is underlined, so it reads as one; its URL is kept on the characters.
        const linked: Style = href
          ? { ...style, hyperlink: { type: 'URL', value: href }, textDecoration: 'UNDERLINE' }
          : style
        return inline(children, linked)
      }
      case 'br':
        return [{ text: '\n', style }]
      case 'img': {
        const alt = attribute(node, 'alt')
        return alt ? [{ text: alt, style }] : []
      }
      case 'input':
        return [{ text: isChecked(node) ? TASK_DONE : TASK_OPEN, style }]
      default:
        return inline(children, style)
    }
  })
}

/**
 * A list item's paragraphs: its words as one bullet, any later paragraph under it, and its nested
 * lists a level deeper. An item with no words before a nested list is a bullet of its own.
 */
/**
 * Inline nodes with their soft line breaks read as the spaces they show as, so an item written
 * over several lines stays one item; a hard break stays a break.
 */
function softBreaksAsSpaces(nodes: readonly Node[]): Node[] {
  return nodes.map((node): Node => {
    if (typeof node === 'string') return node.replace(/\n/g, ' ')
    if (!isElement(node) || node[0] === 'br') return node
    return [node[0], node[1], ...softBreaksAsSpaces(childrenOf(node))]
  })
}

function itemParagraphs(item: ElementNode, bullet: TextParagraphStyle, depth: number): Paragraph[] {
  const paragraphs: Paragraph[] = []
  let words: Node[] = []
  const flush = () => {
    if (words.length === 0 && paragraphs.length > 0) return
    const style = paragraphs.length === 0 ? bullet : PLAIN_PARAGRAPH
    appendAll(paragraphs, splitBreaks(inline(softBreaksAsSpaces(words), {}), style))
    words = []
  }
  for (const child of childrenOf(item)) {
    if (!isElement(child) || !BLOCK_TAGS.has(child[0])) {
      words.push(child)
    } else if (child[0] === 'p') {
      appendAll(words, childrenOf(child))
      flush()
    } else {
      flush()
      appendAll(paragraphs, blocks(child, depth + 1))
    }
  }
  flush()
  return paragraphs
}

/** A block's paragraphs: its lines, or its list's items with their levels. */
function blocks(node: ElementNode, depth = 0): Paragraph[] {
  const [tag] = node
  if (tag === 'ul' || tag === 'ol') {
    const bullet: TextParagraphStyle = {
      listType: tag === 'ol' ? 'ORDERED' : 'UNORDERED',
      indentation: Math.min(depth + 1, MAX_LIST_INDENTATION)
    }
    return childrenOf(node)
      .filter(isElement)
      .flatMap((item) => itemParagraphs(item, bullet, depth))
  }
  const children = childrenOf(node)
  // A quote of several paragraphs holds them as elements; a short one holds its words.
  if (children.some((child) => isElement(child) && BLOCK_TAGS.has(child[0])))
    return children.filter(isElement).flatMap((child) => blocks(child, depth))
  return splitBreaks(inline(children, {}), PLAIN_PARAGRAPH)
}

/** The style a run keeps: what differs from the text's own. */
function ownStyle(style: Style, base: SpecTextBase): Style {
  const own = { ...style }
  if (own.fontWeight === base.fontWeight) delete own.fontWeight
  if (own.italic === base.italic) delete own.italic
  if (own.fontFamily === base.fontFamily) delete own.fontFamily
  return own
}

/**
 * The characters, ranges, and paragraphs a block's tree sets on a text in `base`'s style: bold,
 * italic, strikethrough, inline code in the spec's monospace face, underlined links, task boxes,
 * and lists as paragraphs.
 */
export function blockText(node: ElementNode, base: SpecTextBase): SpecText {
  return paragraphsText(blocks(node), (style) => ownStyle(style, base))
}

/** How a stretch of characters is marked up, relative to its text's own style. */
interface Marks {
  bold: boolean
  italic: boolean
  strike: boolean
  code: boolean
  link: string | null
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
    link: style.hyperlink?.type === 'URL' ? style.hyperlink.value : null
  }
}

function sameMarks(a: Marks, b: Marks): boolean {
  return (
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.strike === b.strike &&
    a.code === b.code &&
    a.link === b.link
  )
}

function marked(text: string, marks: Marks): Node {
  let node: Node = marks.code ? ['code', {}, text] : text
  if (marks.italic) node = ['em', {}, node]
  if (marks.bold) node = ['strong', {}, node]
  if (marks.strike) node = ['del', {}, node]
  if (marks.link) node = ['a', { href: marks.link }, node]
  return node
}

/** Each line of a text as inline nodes, with its paragraph's style. */
function textLines(text: SpecTextLayer): { nodes: Node[]; paragraph: TextParagraphStyle }[] {
  const styles: Style[] = Array.from({ length: text.text.length }, () => ({}))
  for (const run of text.styleRuns) {
    for (let index = run.start; index < Math.min(run.start + run.length, styles.length); index++)
      styles[index] = run.style
  }
  let start = 0
  return text.text.split('\n').map((line, index) => {
    const nodes: Node[] = []
    let from = 0
    for (let offset = 1; offset <= line.length; offset++) {
      const previous = marksOf(styles[start + offset - 1] ?? {}, text)
      if (offset < line.length && sameMarks(previous, marksOf(styles[start + offset] ?? {}, text)))
        continue
      nodes.push(marked(line.slice(from, offset), previous))
      from = offset
    }
    start += line.length + 1
    return { nodes, paragraph: text.textParagraphs[index] ?? PLAIN_PARAGRAPH }
  })
}

/** Lines joined as one run of inline content, each break kept as `separator`. */
function joined(lines: readonly { nodes: Node[] }[], separator: string): Node[] {
  return lines.flatMap((line, index) => (index > 0 ? [separator, ...line.nodes] : line.nodes))
}

/** The task box a list item's words start with, if any. */
function taskBox(words: string): string | null {
  return [TASK_DONE, TASK_OPEN].find((box) => words.startsWith(box)) ?? null
}

/** Comark's task list classes, which its writer reads a checkbox item by. */
const TASK_LIST = { class: 'contains-task-list' }
const TASK_ITEM = { class: 'task-list-item' }

/**
 * A list item, its leading task box read back as Comark's checkbox in a list that was a task
 * list; elsewhere the box is the words it shows.
 */
function listItem(nodes: Node[], tasks: boolean): ElementNode {
  const [first, ...rest] = nodes
  const box = tasks && typeof first === 'string' ? taskBox(first) : null
  if (typeof first !== 'string' || !box) return ['li', {}, ...nodes]
  const checkbox: ElementNode = [
    'input',
    {
      class: 'task-list-item-checkbox',
      type: 'checkbox',
      ':disabled': 'true',
      ...(box === TASK_DONE ? { ':checked': 'true' } : {})
    }
  ]
  return ['li', { ...TASK_ITEM }, checkbox, first.slice(box.length), ...rest]
}

function listElement(paragraph: TextParagraphStyle): ElementNode {
  return [listTag(paragraph), {}]
}

/** A list's items, nested by their levels, as Comark's tree. */
function listTag(paragraph: TextParagraphStyle): string {
  return paragraph.listType === 'ORDERED' ? 'ol' : 'ul'
}

/** A list item's words as a paragraph of their own, as an item holding several paragraphs does. */
function asParagraph(item: ElementNode): void {
  const words = childrenOf(item).filter((child) => !isElement(child) || !BLOCK_TAGS.has(child[0]))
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
  const tasks = isTaskList(original)
  const root = listElement(lines[0]?.paragraph ?? PLAIN_PARAGRAPH)
  // An ordered list keeps the number it started at.
  const start = attribute(original, 'start')
  if (root[0] === 'ol' && original[0] === 'ol' && start) root[1].start = start
  const stack: { list: ElementNode; level: number; owner: ElementNode | null }[] = [
    { list: root, level: 1, owner: null }
  ]
  for (const { nodes, paragraph } of lines) {
    const current = () => stack.at(-1) ?? stack[0]
    const last = childrenOf(current().list).at(-1)
    if (paragraph.listType === 'NONE' && isElement(last)) {
      asParagraph(last)
      last.push(['p', {}, ...nodes])
      continue
    }
    const level = Math.max(paragraph.indentation, 1)
    while (stack.length > 1 && current().level > level) stack.pop()
    const top = current()
    if (level > top.level) {
      const parent = childrenOf(top.list).at(-1)
      const owner: ElementNode = isElement(parent) ? parent : ['li', {}]
      if (!isElement(parent)) top.list.push(owner)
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
    const item = listItem(nodes, tasks)
    if (item[1].class) Object.assign(list[1], TASK_LIST)
    list.push(item)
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
  return childrenOf(node).some((child) => isElement(child) && isTaskList(child))
}

/** A line of a text as inline nodes, with its paragraph's style. */
type TextLine = { nodes: Node[]; paragraph: TextParagraphStyle }

/**
 * A quote's tree: its words as one paragraph when it held only words, or its paragraphs and
 * lists as blocks of their own when it held blocks, as a quoted list does.
 */
function quoteTree(lines: readonly TextLine[], original: ElementNode): ElementNode {
  const heldBlocks = childrenOf(original).some(
    (child) => isElement(child) && BLOCK_TAGS.has(child[0])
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

/**
 * Text moved into an empty block of another kind, as typed shorthand turns a paragraph into one:
 * into an empty list each line becomes an item, the first with its box in a task list.
 */
export function textForBlock(text: SpecTextLayer, empty: ElementNode): SpecTextLayer {
  const [tag] = empty
  if (tag !== 'ul' && tag !== 'ol') return text
  const listType = tag === 'ol' ? 'ORDERED' : 'UNORDERED'
  const box = isTaskList(empty) ? `${TASK_OPEN} ` : ''
  return {
    ...text,
    text: box + text.text,
    styleRuns: text.styleRuns.map((run) => ({ ...run, start: run.start + box.length })),
    textParagraphs: Array.from({ length: paragraphCount(text.text) }, (_, index) =>
      withListType(paragraphStyleAt(text.textParagraphs, index), listType)
    )
  }
}

/** A code block's text, from its tree. */
export function codeBlockText(node: ElementNode): string {
  const code = childrenOf(node).find((child) => isElement(child) && child[0] === 'code')
  const source = isElement(code) ? childrenOf(code) : childrenOf(node)
  return source.filter((child): child is string => typeof child === 'string').join('')
}

/** A code block's tree with new text, in the language it was written in. */
export function codeBlock(text: string, original: ElementNode): ElementNode {
  const language = attribute(original, 'language')
  return ['pre', language ? { language } : {}, ['code', {}, text]]
}
