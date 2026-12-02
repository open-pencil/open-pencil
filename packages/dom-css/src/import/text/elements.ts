import type { DesignElement, DesignNode, DesignStyleDeclaration } from '#dom-css/types'
import { omit } from 'es-toolkit'

import { pickStyle } from '../css-values'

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
