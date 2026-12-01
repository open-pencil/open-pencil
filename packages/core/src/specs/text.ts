import type { ElementNode, Node } from 'comark/core'

import type {
  CharacterStyleOverride,
  SceneNode,
  StyleRun,
  TextParagraphStyle
} from '@open-pencil/scene-graph'
import { SPEC_CODE_FONT_FAMILY } from '@open-pencil/scene-graph/generated'
import {
  appendStyleRun,
  MAX_LIST_INDENTATION,
  PLAIN_PARAGRAPH,
  trimParagraphStyles
} from '@open-pencil/scene-graph/text'
import { appendAll } from '@open-pencil/std/arrays'

import { childrenOf, isElement } from './parse'

type Style = CharacterStyleOverride

/** The text fields a block's Markdown sets, and reads back from. */
export type SpecText = Pick<SceneNode, 'text' | 'styleRuns' | 'textParagraphs'>

/** A text's own style, which a block's marks are relative to. */
export type SpecTextBase = Pick<SceneNode, 'fontFamily' | 'fontWeight' | 'italic'>

/** The text of a whole text layer, with its own style. */
export type SpecTextLayer = SpecText & SpecTextBase

interface Segment {
  text: string
  style: Style
}

interface Paragraph {
  segments: Segment[]
  style: TextParagraphStyle
}

const BOLD = 700
/** The weight from which characters read as bold. */
const BOLD_FROM = 600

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

/** Paragraphs of segments, a line break inside one starting another of the same style. */
function lines(segments: Segment[], style: TextParagraphStyle): Paragraph[] {
  const paragraphs: Paragraph[] = [{ segments: [], style }]
  for (const segment of segments) {
    for (const [index, line] of segment.text.split('\n').entries()) {
      if (index > 0) paragraphs.push({ segments: [], style })
      if (line) paragraphs.at(-1)?.segments.push({ text: line, style: segment.style })
    }
  }
  return paragraphs
}

/**
 * A list item's paragraphs: its words as one bullet, any later paragraph under it, and its nested
 * lists a level deeper. An item with no words before a nested list is a bullet of its own.
 */
function itemParagraphs(item: ElementNode, bullet: TextParagraphStyle, depth: number): Paragraph[] {
  const paragraphs: Paragraph[] = []
  let words: Node[] = []
  const flush = () => {
    if (words.length === 0 && paragraphs.length > 0) return
    const style = paragraphs.length === 0 ? bullet : PLAIN_PARAGRAPH
    appendAll(paragraphs, lines(inline(words, {}), style))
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
  return lines(inline(children, {}), PLAIN_PARAGRAPH)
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
  const paragraphs = blocks(node)
  const runs: StyleRun[] = []
  let text = ''
  for (const [index, paragraph] of paragraphs.entries()) {
    // A newline takes the style of the character before it, as in Figma.
    const segments =
      index < paragraphs.length - 1
        ? [...paragraph.segments, { text: '\n', style: paragraph.segments.at(-1)?.style ?? {} }]
        : paragraph.segments
    for (const segment of segments) {
      appendStyleRun(runs, text.length, segment.text.length, ownStyle(segment.style, base))
      text += segment.text
    }
  }
  const styles = paragraphs.map((paragraph) => ({ ...paragraph.style }))
  return { text, styleRuns: runs, textParagraphs: trimParagraphStyles(styles, styles.length) }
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
    bold:
      !code && (style.fontWeight ?? text.fontWeight) >= BOLD_FROM && text.fontWeight < BOLD_FROM,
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

/** A list item, its leading task box read back as Comark's task-list checkbox. */
function listItem(nodes: Node[]): ElementNode {
  const [first, ...rest] = nodes
  const box = typeof first === 'string' ? taskBox(first) : null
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
  return [paragraph.listType === 'ORDERED' ? 'ol' : 'ul', {}]
}

/** A list's items, nested by their levels, as Comark's tree. */
function listTree(lines: readonly { nodes: Node[]; paragraph: TextParagraphStyle }[]): ElementNode {
  const root = listElement(lines[0]?.paragraph ?? PLAIN_PARAGRAPH)
  const stack: { list: ElementNode; level: number }[] = [{ list: root, level: 1 }]
  for (const { nodes, paragraph } of lines) {
    const level = Math.max(paragraph.indentation, 1)
    while (stack.length > 1 && (stack.at(-1)?.level ?? 1) > level) stack.pop()
    const current = stack.at(-1) ?? stack[0]
    if (level > current.level) {
      const parent = childrenOf(current.list).at(-1)
      const nested = listElement(paragraph)
      if (isElement(parent)) parent.push(nested)
      else current.list.push(['li', {}, nested])
      stack.push({ list: nested, level })
    }
    const list = (stack.at(-1) ?? stack[0]).list
    const item = listItem(nodes)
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
  if (tag === 'ul' || tag === 'ol') return listTree(lines)
  if (tag === 'blockquote') return ['blockquote', {}, ...joined(lines, '\n')]
  if (HEADING_TAGS.has(tag)) return [tag, {}, ...joined(lines, ' ')]
  return ['p', {}, ...joined(lines, '\n')]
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
