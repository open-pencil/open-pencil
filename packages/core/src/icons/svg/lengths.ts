import type { Element } from '@xmldom/xmldom'

import { dimension } from '@open-pencil/scene-graph/css'
import { parseSVGViewBoxValue } from '@open-pencil/scene-graph/parse-path'
import type { Size } from '@open-pencil/scene-graph/primitives'

import { num } from './presentation'
import type { Traversal } from './scope'

/**
 * A length attribute in user units, a percentage resolving against `viewport`, or null when it
 * is missing or not a number.
 */
export function lengthAttribute(
  element: Element | null,
  name: string,
  viewport?: number
): number | null {
  const length = dimension(element?.getAttribute(name)?.trim() ?? '')
  if (!length) return null
  if (length.unit === '%') return viewport === undefined ? null : (length.number / 100) * viewport
  return length.unit === '' || length.unit === 'px' ? length.number : null
}

/** The size of the viewport the outermost `<svg>` sets, which its content's percentages refer to. */
export function outermostViewport(traversal: Traversal): Partial<Size> {
  const svg = traversal.viewport
  const viewBox = parseSVGViewBoxValue(svg?.getAttribute('viewBox') ?? null)
  return {
    width: viewBox?.width ?? lengthAttribute(svg, 'width') ?? undefined,
    height: viewBox?.height ?? lengthAttribute(svg, 'height') ?? undefined
  }
}

/**
 * A coordinate or size of a shape or text as a number, a percentage taking `size`, the viewport's
 * along its axis, where that is known.
 */
export function coordinate(
  element: Element,
  name: string,
  size: number | undefined,
  fallback = 0
): number {
  const isPercentage = element.getAttribute(name)?.trim().endsWith('%') === true
  const resolved = isPercentage ? lengthAttribute(element, name, size) : null
  return resolved ?? num(element, name, fallback)
}
