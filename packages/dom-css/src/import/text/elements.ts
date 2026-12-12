import type { DesignElement, DesignNode, DesignStyleDeclaration } from '#dom-css/types'
import { omit } from 'es-toolkit'

import type { TextParagraphStyle } from '@open-pencil/scene-graph'

import { pickStyle } from '../css-values'

/**
 * The white space CSS collapses (CSS Text 3 §4.1): spaces, tabs, and line breaks, but not a
 * no-break space or other Unicode spaces, which stay as characters.
 */
const COLLAPSIBLE_EDGES = /^[ \t\n\r\f]+|[ \t\n\r\f]+$/g

/** `text` without the white space CSS collapses at its ends. */
export function trimCollapsible(text: string): string {
  return text.replaceAll(COLLAPSIBLE_EDGES, '')
}

/** How many characters of white space CSS collapses `text` starts and ends with. */
export function collapsibleEdges(text: string): { start: number; end: number } {
  const start = /^[ \t\n\r\f]*/.exec(text)?.[0].length ?? 0
  const end = /[ \t\n\r\f]*$/.exec(text)?.[0].length ?? 0
  return { start, end: Math.min(end, text.length - start) }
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
