import type { Element } from '@xmldom/xmldom'

import { dimension } from '@open-pencil/scene-graph/css'
import { parseSVGViewBoxValue } from '@open-pencil/scene-graph/parse-path'
import type { Size } from '@open-pencil/scene-graph/primitives'

import { absolutePixels } from '#core/io/formats/svg/metadata'

import type { Traversal } from './scope'

/**
 * A length attribute in user units, an absolute unit converted and a percentage resolving against `viewport`, or null when it
 * is missing or relative to something else.
 */
export function lengthAttribute(
  element: Element | null,
  name: string,
  viewport?: number
): number | null {
  const length = dimension(element?.getAttribute(name)?.trim() ?? '')
  if (!length) return null
  if (length.unit === '%') return viewport === undefined ? null : (length.number / 100) * viewport
  return absolutePixels(length)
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
 * A coordinate or size of a shape or text, a percentage taking `size`, the viewport's along its
 * axis. A length nothing here resolves, such as one in `em`, counts as its bare number.
 */
export function coordinate(
  element: Element,
  name: string,
  size: number | undefined,
  fallback = 0
): number {
  return (
    lengthAttribute(element, name, size) ??
    dimension(element.getAttribute(name)?.trim() ?? '')?.number ??
    fallback
  )
}
