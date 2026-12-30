import type { Element } from '@xmldom/xmldom'

import { dimension } from '@open-pencil/scene-graph/css'
import { parseSVGViewBoxValue } from '@open-pencil/scene-graph/parse-path'
import type { Size } from '@open-pencil/scene-graph/primitives'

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
