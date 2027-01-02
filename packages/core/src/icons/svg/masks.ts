import type { Element } from '@xmldom/xmldom'

import { parseCSSFraction, parseCSSURLReferences } from '@open-pencil/scene-graph/css'
import type { Size } from '@open-pencil/scene-graph/primitives'

import type { SVGClipPathRegion, SVGMaskInfo } from '#core/icons/types'

import { lengthAttribute } from './lengths'
import {
  DEFAULT_PRESENTATION,
  elementName,
  isElement,
  ownProperty,
  presentationFor,
  type PresentationAttributes
} from './presentation'
import type { Traversal } from './scope'
import { rectPath } from './shapes'

/** The `<mask>` an element's `mask` names, or null when it names nothing that masks. */
export function maskReference(element: Element, traversal: Traversal): Element | null {
  const [id] = parseCSSURLReferences(ownProperty(element, 'mask'))
  const target = id ? traversal.elementsById.get(id) : null
  return target && elementName(target) === 'mask' ? target : null
}

export function maskType(mask: Element): SVGMaskInfo['type'] {
  return ownProperty(mask, 'mask-type')?.trim().toLowerCase() === 'alpha' ? 'ALPHA' : 'LUMINANCE'
}

/**
 * What a `<mask>`'s content inherits: the paint and text styles of the elements around the
 * `<mask>`, not of what it masks, and black where none sets a fill. A hidden element around it,
 * as a page hides the SVG it keeps definitions in, does not hide it.
 */
export function maskContentPresentation(mask: Element): PresentationAttributes {
  const around: Element[] = []
  for (let node = mask.parentNode; node && isElement(node); node = node.parentNode) {
    around.unshift(node)
  }
  const inherited = around.reduce<PresentationAttributes>(
    (presentation, element) => presentationFor(element, presentation),
    { ...DEFAULT_PRESENTATION, fill: '#000000' }
  )
  const { visibility, display } = DEFAULT_PRESENTATION
  return { ...inherited, visibility, display }
}

/** How far a mask reaches by default past the box its region is measured on, on each side. */
const DEFAULT_MARGIN = -0.1
const DEFAULT_EXTENT = 1.2

/**
 * The region a `<mask>` works in, past which it hides everything (CSS Masking 1 §8.2): fractions
 * of the masked element's box, or with `maskUnits="userSpaceOnUse"` lengths under `transform`,
 * whose percentages take `viewport`. `empty` when it has no size, which hides everything, and null
 * when its size is not known.
 */
export function maskRegion(
  mask: Element,
  transform: string | null,
  viewport: Partial<Size>
): SVGClipPathRegion | 'empty' | null {
  const units =
    mask.getAttribute('maskUnits') === 'userSpaceOnUse' ? 'userSpaceOnUse' : 'objectBoundingBox'
  const read = (name: string, size: number | undefined, initial: number): number | null => {
    if (units === 'userSpaceOnUse') {
      return lengthAttribute(mask, name, size) ?? (size === undefined ? null : initial * size)
    }
    return parseCSSFraction(mask.getAttribute(name)) ?? initial
  }
  const x = read('x', viewport.width, DEFAULT_MARGIN)
  const y = read('y', viewport.height, DEFAULT_MARGIN)
  const width = read('width', viewport.width, DEFAULT_EXTENT)
  const height = read('height', viewport.height, DEFAULT_EXTENT)
  if (x === null || y === null || width === null || height === null) return null
  if (width <= 0 || height <= 0) return 'empty'
  return {
    id: 'region',
    paths: [
      {
        d: rectPath({ x, y, width, height }),
        fillRule: 'NONZERO',
        transform: units === 'objectBoundingBox' ? null : transform,
        visible: true
      }
    ],
    units,
    space: transform,
    visible: true
  }
}
