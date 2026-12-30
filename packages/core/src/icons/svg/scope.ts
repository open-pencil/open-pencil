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

export interface Traversal {
  /** The element whose content is read: the document's root, or the `<mask>` drawn. */
  root: Element
  /** The outermost `<svg>`, whose own transform the viewport mapping applies, not its shapes. */
  viewport: Element | null
  elementsById: ReadonlyMap<string, Element>
  nextKey: number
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
  /**
   * The viewport of the nearest nested `<svg>`, which percentages inside it refer to; unset inside
   * the outermost, whose viewport they refer to.
   */
  viewport?: Partial<Size>
}

export function elementLayer(
  traversal: Traversal,
  element: Element,
  kind: SVGElementLayer['kind'],
  scope: Pick<Scope, 'presentation' | 'referenced'>,
  { clip, mask }: { clip: number | null; mask: SVGMaskInfo | null }
): SVGElementLayer {
  return {
    key: traversal.nextKey++,
    kind,
    name: scope.referenced ? null : element.getAttribute('id') || null,
    opacity: opacityValue(inlineStyles(element).get('opacity') ?? element.getAttribute('opacity')),
    visible: presentationVisible(scope.presentation),
    clip,
    mask
  }
}
