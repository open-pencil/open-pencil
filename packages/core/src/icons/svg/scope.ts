import type { Element } from '@xmldom/xmldom'

import type { Size } from '@open-pencil/scene-graph/primitives'

import type {
  SVGClipPathRegion,
  SVGElementLayer,
  SVGMaskInfo,
  SVGTextInfo
} from '#core/icons/types'

import {
  inlineStyles,
  opacityValue,
  presentationVisible,
  type PresentationAttributes
} from './presentation'

/**
 * How many elements a document may draw through references: `<use>`, `clip-path`, and `mask`. Each
 * reference copies what it names, so a small file whose copies hold copies grows without end.
 * The number is a judgment: far more than artwork reuses, and few enough to import in about a
 * second. It is lower than the 500,000 references librsvg allows, since each copied shape becomes a
 * layer here rather than only being drawn.
 */
const MAX_REFERENCED_ELEMENTS = 50_000

export interface Traversal {
  /** The element whose content is read: the document's root, or the `<mask>` drawn. */
  root: Element
  /** The outermost `<svg>`, whose own transform the viewport mapping applies, not its shapes. */
  viewport: Element | null
  elementsById: ReadonlyMap<string, Element>
  nextKey: number
  /** Elements drawn through references so far, counted across the whole document. */
  referenced: { count: number }
  /** `<text>` elements in drawing order; each records how many paths precede it. */
  texts: SVGTextInfo[]
}

/** What an element inherits from the elements around it. */
export interface Scope {
  presentation: PresentationAttributes
  transform: string | null
  clipPaths: SVGClipPathRegion[]
  elements: SVGElementLayer[]
  useStack: ReadonlySet<Element>
  /** Drawn through `<use>` or inside a `<clipPath>`, so ids name the source, not this copy. */
  referenced: boolean
  /** The viewport percentages refer to: the nearest nested `<svg>`'s, or the outermost's. */
  viewport: Partial<Size>
}

/** Whether the document has drawn as much through references as it may. */
export function isPastReferenceLimit({ referenced }: Traversal): boolean {
  return referenced.count >= MAX_REFERENCED_ELEMENTS
}

export function elementLayer(
  traversal: Traversal,
  element: Element,
  kind: SVGElementLayer['kind'],
  scope: Pick<Scope, 'presentation' | 'referenced'>,
  { clip, mask, hidden }: { clip: number | null; mask: SVGMaskInfo | null; hidden: boolean }
): SVGElementLayer {
  return {
    key: traversal.nextKey++,
    kind,
    name: scope.referenced ? null : element.getAttribute('id') || null,
    opacity: opacityValue(inlineStyles(element).get('opacity') ?? element.getAttribute('opacity')),
    visible: !hidden && presentationVisible(scope.presentation),
    clip,
    mask
  }
}
