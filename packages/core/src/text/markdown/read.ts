import type { ElementNode, Node } from 'comark/core'
import { omitBy } from 'es-toolkit'

import type {
  CharacterStyleOverride,
  SceneNode,
  StyleRun,
  TextParagraphStyle
} from '@open-pencil/scene-graph'
import {
  appendStyleRun,
  MAX_LIST_INDENTATION,
  PLAIN_PARAGRAPH,
  trimParagraphStyles
} from '@open-pencil/scene-graph/text'
import { appendAll } from '@open-pencil/std/arrays'

import { isMarkdownElement, markdownAttribute, markdownChildren } from './tree'

type Style = CharacterStyleOverride

/** A text's characters, ranges, and paragraphs, as Markdown gives them. */
export interface MarkdownText {
  text: string
  styleRuns: StyleRun[]
  textParagraphs: TextParagraphStyle[]
}

/** A stretch of a paragraph's characters and their style over the text's own. */
export interface Segment {
  text: string
  style: Style
}

/** One paragraph of a text: its segments and its list style. */
export interface Paragraph {
  segments: Segment[]
  style: TextParagraphStyle
}

/**
 * How a text styles what Markdown marks, where texts differ: a FigJam text sizes headings and
 * sets code in Roboto Mono, a spec's block takes its heading size from the block.
 */
export interface MarkdownStyles {
  bold: (style: Style) => Style
  heading: (style: Style, level: number) => Style
  quote: (style: Style) => Style
  code: (style: Style) => Style
  link: (style: Style, href: string) => Style
  /** A `:token{…}` component as the characters it shows; left out, its words as they are. */
  token?: (attributes: Record<string, unknown>, style: Style) => Segment[]
}

export const BOLD = 700

/**
 * An unchecked and a checked task as a text shows them, where Markdown writes `[ ]` and `[x]`:
 * emoji, which every platform draws.
 */
export const TASK_OPEN = '⬜'
export const TASK_DONE = '✅'

export const HEADING_TAGS: ReadonlyMap<string, number> = new Map([
  ['h1', 1],
  ['h2', 2],
  ['h3', 3],
  ['h4', 4],
  ['h5', 5],
  ['h6', 6]
])

/** Elements whose content a page never shows. */
const HIDDEN_TAGS = new Set(['script', 'style', 'template', 'head', 'title'])

/**
 * Elements that sit on lines of their own: Markdown's blocks and HTML's, which a paragraph's
 * words do not run into.
 */
export const BLOCK_TAGS: ReadonlySet<string> = new Set([
  ...HEADING_TAGS.keys(),
  'p',
  'ul',
  'ol',
  'li',
  'blockquote',
  'pre',
  'table',
  'hr',
  'address',
  'article',
  'aside',
  'dd',
  'details',
  'div',
  'dl',
  'dt',
  'figcaption',
  'figure',
  'footer',
  'form',
  'header',
  'main',
  'nav',
  'section',
  'summary'
])

/** Whether a node is a block, which sits on lines of its own (`BLOCK_TAGS`). */
export function isMarkdownBlock(node: Node): node is ElementNode {
  return isMarkdownElement(node) && BLOCK_TAGS.has(node[0])
}

/** Whether a checkbox is checked, as Comark writes the attribute it read. */
function isChecked(node: ElementNode): boolean {
  return node[1][':checked'] === 'true' || node[1].checked === true
}

/** Inline nodes as styled segments: emphasis, code, links, breaks, and task boxes. */
function inline(nodes: readonly Node[], style: Style, styles: MarkdownStyles): Segment[] {
  return nodes.flatMap((node): Segment[] => {
    if (typeof node === 'string') return [{ text: node, style }]
    if (!isMarkdownElement(node) || HIDDEN_TAGS.has(node[0])) return []
    const children = markdownChildren(node)
    switch (node[0]) {
      case 'strong':
      case 'b':
        return inline(children, styles.bold(style), styles)
      case 'em':
      case 'i':
        return inline(children, { ...style, italic: true }, styles)
      case 'del':
      case 's':
        return inline(children, { ...style, textDecoration: 'STRIKETHROUGH' }, styles)
      case 'code':
        return inline(children, styles.code(style), styles)
      case 'a': {
        const href = markdownAttribute(node, 'href')
        return inline(children, href ? styles.link(style, href) : style, styles)
      }
      case 'br':
        return [{ text: '\n', style }]
      case 'img': {
        const alt = markdownAttribute(node, 'alt')
        return alt ? [{ text: alt, style }] : []
      }
      case 'input':
        return [{ text: isChecked(node) ? TASK_DONE : TASK_OPEN, style }]
      case 'token':
        return styles.token ? styles.token(node[1], style) : inline(children, style, styles)
      default:
        return inline(children, style, styles)
    }
  })
}

/** Paragraphs of segments, a hard break inside one starting another of the same style. */
export function splitBreaks(segments: Segment[], style: TextParagraphStyle): Paragraph[] {
  const paragraphs: Paragraph[] = [{ segments: [], style }]
  for (const segment of segments) {
    const lines = segment.text.split('\n')
    for (const [index, line] of lines.entries()) {
      if (index > 0) paragraphs.push({ segments: [], style })
      if (line) paragraphs.at(-1)?.segments.push({ text: line, style: segment.style })
    }
  }
  return paragraphs
}

/**
 * Inline nodes with their soft line breaks read as the spaces they show as, so a list item
 * written over several lines stays one item; a hard break stays a break.
 */
function softBreaksAsSpaces(nodes: readonly Node[]): Node[] {
  return nodes.map((node): Node => {
    if (typeof node === 'string') return node.replace(/\n/g, ' ')
    if (!isMarkdownElement(node) || node[0] === 'br') return node
    return [node[0], node[1], ...softBreaksAsSpaces(markdownChildren(node))]
  })
}

/** Where a reading is: the style of its words, and how deep in lists it is. */
interface Reading {
  style: Style
  depth: number
  styles: MarkdownStyles
}

/**
 * A list item's paragraphs: its words as one bullet, any later paragraph under it, and its nested
 * lists a level deeper. An item with no words before a nested list is a bullet of its own.
 */
/** Whether a node is the checkbox Comark reads a task item's `[ ]` or `[x]` as. */
function isTaskBox(node: Node | undefined): node is ElementNode {
  return (
    node !== undefined &&
    isMarkdownElement(node) &&
    node[0] === 'input' &&
    markdownAttribute(node, 'type') === 'checkbox'
  )
}

/** The first node of a run that is not blank space. */
function leadingNode(nodes: readonly Node[]): Node | undefined {
  return nodes.find((node) => typeof node !== 'string' || node.trim() !== '')
}

/** A task item's words without the box they start with, nor the space after it. */
function withoutBox(nodes: readonly Node[]): Node[] {
  const index = nodes.findIndex(isTaskBox)
  if (index === -1) return [...nodes]
  const after = nodes.slice(index + 1)
  const next = after.at(0)
  // The space between the box and the words goes with the box.
  const words = typeof next === 'string' ? [next.replace(/^\s+/, ''), ...after.slice(1)] : after
  return [...nodes.slice(0, index), ...words.filter((node) => node !== '')]
}

/**
 * A task item's box, which Comark puts before its words, alone or in its first paragraph: its
 * tick, and the item with the box taken out; null for an item of no task.
 */
export function taskItem(item: ElementNode): { checked: boolean; item: ElementNode } | null {
  // Only a checkbox the item's words start with is its box; one among them is a word.
  const children = markdownChildren(item)
  const lead = leadingNode(children)
  const first = lead !== undefined && isMarkdownElement(lead) ? lead : undefined
  const inParagraph = first?.[0] === 'p' ? leadingNode(markdownChildren(first)) : undefined
  const box = [first, inParagraph].find(isTaskBox)
  if (!box) return null
  const [tag, attributes] = item
  const rest =
    first && first !== box && first[0] === 'p'
      ? children.map((child) =>
          child === first
            ? ([...first.slice(0, 2), ...withoutBox(markdownChildren(first))] as ElementNode)
            : child
        )
      : withoutBox(children)
  return { checked: isChecked(box), item: [tag, attributes, ...rest] }
}

function itemParagraphs(
  listed: ElementNode,
  listStyle: TextParagraphStyle,
  reading: Reading
): Paragraph[] {
  // A task item is a checklist item, its box drawn rather than written.
  const task = taskItem(listed)
  const item = task?.item ?? listed
  const bullet: TextParagraphStyle = task
    ? { ...listStyle, listType: 'CHECKLIST', ...(task.checked ? { checked: true } : {}) }
    : listStyle
  const paragraphs: Paragraph[] = []
  let words: Node[] = []
  const flush = () => {
    if (words.length === 0 && paragraphs.length > 0) return
    const style = paragraphs.length === 0 ? bullet : PLAIN_PARAGRAPH
    appendAll(
      paragraphs,
      splitBreaks(inline(softBreaksAsSpaces(words), reading.style, reading.styles), style)
    )
    words = []
  }
  for (const child of markdownChildren(item)) {
    const level = isMarkdownElement(child) ? HEADING_TAGS.get(child[0]) : undefined
    if (!isMarkdownBlock(child)) {
      words.push(child)
    } else if (child[0] === 'p') {
      appendAll(words, markdownChildren(child))
      flush()
    } else if (level !== undefined) {
      // A heading in an item is its words, set as a heading, on the item's bullet when first.
      if (words.length > 0) flush()
      const style = reading.styles.heading(reading.style, level)
      const paragraph = paragraphs.length === 0 ? bullet : PLAIN_PARAGRAPH
      appendAll(
        paragraphs,
        splitBreaks(inline(markdownChildren(child), style, reading.styles), paragraph)
      )
    } else {
      flush()
      appendAll(paragraphs, blockParagraphs(child, { ...reading, depth: reading.depth + 1 }))
    }
  }
  flush()
  return paragraphs
}

/** A container's paragraphs: its runs of words as paragraphs, between its blocks. */
function containerParagraphs(nodes: readonly Node[], reading: Reading): Paragraph[] {
  const paragraphs: Paragraph[] = []
  let words: Node[] = []
  const flush = () => {
    if (words.length > 0)
      appendAll(
        paragraphs,
        splitBreaks(inline(words, reading.style, reading.styles), PLAIN_PARAGRAPH)
      )
    words = []
  }
  for (const node of nodes) {
    if (isMarkdownBlock(node)) {
      flush()
      appendAll(paragraphs, blockParagraphs(node, reading))
    } else if (typeof node === 'string' || isMarkdownElement(node)) {
      words.push(node)
    }
  }
  flush()
  return paragraphs
}

/** A list's items as list paragraphs at its level. */
function listParagraphs(node: ElementNode, reading: Reading): Paragraph[] {
  const bullet: TextParagraphStyle = {
    listType: node[0] === 'ol' ? 'ORDERED' : 'UNORDERED',
    indentation: Math.min(reading.depth + 1, MAX_LIST_INDENTATION)
  }
  return markdownChildren(node)
    .filter(isMarkdownElement)
    .flatMap((item) => itemParagraphs(item, bullet, reading))
}

/** A code block's lines, each a paragraph of code. */
function codeParagraphs(node: ElementNode, reading: Reading): Paragraph[] {
  const style = reading.styles.code(reading.style)
  return codeText(node)
    .split('\n')
    .map((line) => ({ segments: line ? [{ text: line, style }] : [], style: PLAIN_PARAGRAPH }))
}

/** A table's rows, each a paragraph of its cells a tab apart; the text model has no tables. */
function tableParagraphs(node: ElementNode, reading: Reading): Paragraph[] {
  const rows = markdownChildren(node)
    .filter(isMarkdownElement)
    .flatMap((part) =>
      part[0] === 'tr' ? [part] : markdownChildren(part).filter(isMarkdownElement)
    )
  // A break in a cell, such as `<br>`, starts a paragraph, as in any other words.
  return rows.flatMap((row) =>
    splitBreaks(
      markdownChildren(row)
        .filter(isMarkdownElement)
        .flatMap((cell, index) => [
          ...(index > 0 ? [{ text: '\t', style: reading.style }] : []),
          ...inline(markdownChildren(cell), reading.style, reading.styles)
        ]),
      PLAIN_PARAGRAPH
    )
  )
}

/** A block's paragraphs: its lines, a list's items with their levels, or a container's blocks. */
function blockParagraphs(node: ElementNode, reading: Reading): Paragraph[] {
  const [tag] = node
  const level = HEADING_TAGS.get(tag)
  if (level !== undefined) {
    const style = reading.styles.heading(reading.style, level)
    return splitBreaks(inline(markdownChildren(node), style, reading.styles), PLAIN_PARAGRAPH)
  }
  switch (tag) {
    case 'ul':
    case 'ol':
      return listParagraphs(node, reading)
    case 'pre':
      return codeParagraphs(node, reading)
    case 'table':
      return tableParagraphs(node, reading)
    case 'hr':
      return []
    case 'blockquote':
      return containerParagraphs(markdownChildren(node), {
        ...reading,
        style: reading.styles.quote(reading.style)
      })
    default:
      return containerParagraphs(markdownChildren(node), reading)
  }
}

/**
 * Comark's tree of Markdown as paragraphs of styled segments: headings, emphasis, code, links,
 * task boxes, lists as list paragraphs, quotes, tables as rows, and HTML as the words a page shows.
 */
export function markdownParagraphs(nodes: readonly Node[], styles: MarkdownStyles): Paragraph[] {
  return containerParagraphs(nodes, { style: {}, depth: 0, styles })
}

/** A code block's text, from its tree. */
export function codeText(node: ElementNode): string {
  const code = markdownChildren(node).find(
    (child) => isMarkdownElement(child) && child[0] === 'code'
  )
  const source = isMarkdownElement(code) ? markdownChildren(code) : markdownChildren(node)
  return source.filter((child): child is string => typeof child === 'string').join('')
}

/** The fields a text's own style sets, which a run keeps only where it differs. */
export type MarkdownBase = Partial<
  Pick<SceneNode, 'fontSize' | 'fontWeight' | 'fontFamily' | 'italic'>
>

const BASE_FIELDS = ['fontSize', 'fontWeight', 'fontFamily', 'italic'] as const

/** The style a run keeps: what differs from the text's own. */
export function ownStyle(style: Style, base: MarkdownBase): Style {
  return omitBy(
    style,
    (value, field) => isBaseField(field) && field in base && value === base[field]
  )
}

function isBaseField(field: string): field is (typeof BASE_FIELDS)[number] {
  return BASE_FIELDS.some((base) => base === field)
}

/**
 * Paragraphs as a text's characters, ranges, and paragraph styles, a newline apart, each run
 * keeping what `own` keeps of its segment's style.
 */
export function paragraphsText(
  paragraphs: readonly Paragraph[],
  own: (style: Style) => Style
): MarkdownText {
  if (paragraphs.length === 0) return { text: '', styleRuns: [], textParagraphs: [] }
  const runs: StyleRun[] = []
  let text = ''
  for (const [index, paragraph] of paragraphs.entries()) {
    // A newline takes the style of the character before it, as in Figma.
    const segments =
      index < paragraphs.length - 1
        ? [...paragraph.segments, { text: '\n', style: paragraph.segments.at(-1)?.style ?? {} }]
        : paragraph.segments
    for (const segment of segments) {
      appendStyleRun(runs, text.length, segment.text.length, own(segment.style))
      text += segment.text
    }
  }
  const styles = paragraphs.map((paragraph) => ({ ...paragraph.style }))
  return { text, styleRuns: runs, textParagraphs: trimParagraphStyles(styles, styles.length) }
}
