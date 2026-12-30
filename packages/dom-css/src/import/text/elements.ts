import type { DesignElement, DesignNode, DesignStyleDeclaration } from '#dom-css/types'
import { omit } from 'es-toolkit'

import type { TextParagraphStyle } from '@open-pencil/scene-graph'

import { pickStyle } from '../css-values'

/**
 * Whether a character is white space CSS collapses (CSS Text 3 §4.1): a space, a tab, or a line
 * break, but not a no-break space or other Unicode spaces, which stay as characters.
 */
function isCollapsible(character: string | undefined): boolean {
  return (
    character === ' ' ||
    character === '\t' ||
    character === '\n' ||
    character === '\r' ||
    character === '\f'
  )
}

/**
 * How many characters of white space CSS collapses `text` starts and ends with, scanned from each
 * end, so a long run of spaces inside it costs nothing.
 */
export function collapsibleEdges(text: string): { start: number; end: number } {
  let start = 0
  while (start < text.length && isCollapsible(text[start])) start++
  let end = 0
  while (end < text.length - start && isCollapsible(text[text.length - 1 - end])) end++
  return { start, end }
}

/** `text` without the white space CSS collapses at its ends. */
export function trimCollapsible(text: string): string {
  const { start, end } = collapsibleEdges(text)
  return text.slice(start, text.length - end)
}

export function isWhitespace(node: DesignNode): boolean {
  return node.type === 'text' && node.text.trim() === ''
}

/**
 * A list item's paragraph style: a task item, which starts with a checkbox as a page writes
 * `[ ]` and `[x]`, is a checklist item with that box's tick, the box drawn rather than written.
 */
export function listItemParagraph(
  item: DesignElement,
  listed: TextParagraphStyle
): { box?: DesignElement; paragraph: TextParagraphStyle } {
  const first = item.children.find((child) => !isWhitespace(child))
  const isBox =
    first?.type === 'element' &&
    first.tagName.toLowerCase() === 'input' &&
    Object.hasOwn(first.attrs, 'type') &&
    first.attrs.type.toLowerCase() === 'checkbox'
  if (!isBox) return { paragraph: listed }
  const checked = Object.hasOwn(first.attrs, 'checked') ? { checked: true } : {}
  return { box: first, paragraph: { ...listed, listType: 'CHECKLIST', ...checked } }
}

export function textContent(node: DesignNode): string {
  if (node.type === 'text') return node.text
  return node.children.map(textContent).join('')
}

export function isTextLikeElement(node: DesignElement): boolean {
  return [
    'span',
    'p',
    'label',
    'strong',
    'em',
    'button',
    'a',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6'
  ].includes(node.tagName.toLowerCase())
}

/**
 * What places and sizes an element of text's box, which its text layer takes itself: an absolute
 * or fixed position with its offsets, a width and height, and how it aligns across its flow. A
 * relative position shifts the box from where layout puts it, which a layer cannot, so it keeps a
 * box of its own.
 */
const TEXT_PLACEMENT = ['top', 'right', 'bottom', 'left', 'width', 'height', 'align-self']

/**
 * The style of an element of text without what its text layer places and sizes itself. A placed
 * element is laid out as a block whatever its own display, so that block is no box of its own
 * either. An element without text, such as an empty overlay, has no text layer to take them.
 */
export function textBoxStyle(
  element: DesignElement,
  style: DesignStyleDeclaration
): DesignStyleDeclaration {
  if (element.children.length === 0) return style
  const position = pickStyle(style, 'position')?.trim()
  if (position !== 'absolute' && position !== 'fixed') return omit(style, TEXT_PLACEMENT)
  const blockified = pickStyle(style, 'display')?.trim() === 'block'
  return omit(style, ['position', ...TEXT_PLACEMENT, ...(blockified ? ['display'] : [])])
}
