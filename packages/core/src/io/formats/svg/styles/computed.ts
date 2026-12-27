import { isEmptyObject } from 'es-toolkit'

import type { DesignElement } from '@open-pencil/dom-css'

/** The SVG paint properties, with the computed values they start from (SVG 2 §13). */
export const INITIAL_PAINT: Readonly<Record<string, string>> = {
  fill: 'rgb(0, 0, 0)',
  'fill-opacity': '1',
  'fill-rule': 'nonzero',
  stroke: 'none',
  'stroke-width': '1px',
  'stroke-opacity': '1',
  'stroke-linecap': 'butt',
  'stroke-linejoin': 'miter',
  'stroke-dasharray': 'none'
}

/**
 * The text properties SVG `<text>` draws with, which it inherits from the page: the root takes
 * whatever the page computed for it, since its own parent is HTML.
 */
const TEXT_PROPERTIES = [
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'direction',
  'text-anchor',
  'letter-spacing'
]

/** Whether an element and what it holds show, inherited as the text properties are. */
const VISIBILITY_PROPERTIES = ['visibility']

/**
 * The properties SVG reads that an element does not inherit, with their initial values: each is
 * written where the element's own value is another, whatever its parent's is.
 */
const OWN_PROPERTIES: Readonly<Record<string, string>> = {
  opacity: '1',
  display: 'inline',
  'stop-color': 'rgb(0, 0, 0)',
  'stop-opacity': '1'
}

export const SVG_STYLE_PROPERTIES = [
  ...Object.keys(INITIAL_PAINT),
  ...TEXT_PROPERTIES,
  ...VISIBILITY_PROPERTIES
]

/** A paint's computed value when it is the element's color, as the HTML engine reports it. */
const CURRENT_COLOR_KEYWORD = 'currentcolor'

/** The color an SVG's artwork is drawn in, and the declaration it comes from when it names one. */
export interface ArtworkColor {
  color: string | undefined
  reference: string | undefined
}

export function artworkColor(element: DesignElement): ArtworkColor {
  return { color: element.computedStyle?.color, reference: element.references?.color }
}

/** Whether an element takes the artwork's color, from the same declaration, so it tints it. */
function takesArtworkColor(element: DesignElement, artwork: ArtworkColor): boolean {
  const own = artworkColor(element)
  return own.color === artwork.color && own.reference === artwork.reference
}

/**
 * Whether the element sets a property itself, as an attribute or inline, which the import reads
 * over what it inherits: CSS's value then has to be written, even one equal to what it inherits.
 */
function setsItself(element: DesignElement, property: string): boolean {
  return (
    property in element.attrs ||
    (element.inlineStyle !== undefined && property in element.inlineStyle)
  )
}

/** The properties an element does not inherit, where it sets them or they are not initial. */
function ownStyles(element: DesignElement): Record<string, string> {
  const own: Record<string, string> = {}
  for (const [property, initial] of Object.entries(OWN_PROPERTIES)) {
    const value = element.computedStyle?.[property]?.trim()
    if (value !== undefined && (value !== initial || setsItself(element, property))) {
      own[property] = value
    }
  }
  return own
}

/**
 * An SVG element with the styles CSS computes for it written into its `style`, and its children
 * likewise: the paint, text, and visibility its page's or its own stylesheets give it, over its
 * presentation attributes as a browser cascades them. A value is written where it differs from
 * what the element inherits, or for opacity and display from their initial value, and wherever
 * the element sets the property itself, so CSS's value replaces the attribute it overrides. A paint the runtime
 * computes to `currentcolor`, as the HTML engine reports it, stays `currentColor`, and an element
 * whose color is not the color the markup gives it has that color written, so only the
 * artwork's tints it. `inherited.color` is the color the markup gives, unset for the artwork's.
 */
export function withComputedPaint(
  element: DesignElement,
  inherited: Readonly<Partial<Record<string, string>>>,
  artwork: ArtworkColor
): DesignElement {
  const style = element.computedStyle
  const own: Partial<Record<string, string>> = {}
  const paint: Record<string, string> = {}
  for (const property of SVG_STYLE_PROPERTIES) {
    const computed = style?.[property]?.trim()
    const current = computed === CURRENT_COLOR_KEYWORD
    const value = current ? 'currentColor' : computed
    const parent = inherited[property]
    own[property] = value ?? parent
    if (value === undefined || (value === parent && !setsItself(element, property))) continue
    paint[property] = value
  }
  Object.assign(paint, ownStyles(element))
  // An element with a color of its own, even one of the same value, paints `currentColor` in it,
  // which the markup's `color` says, so only the artwork's color tints the artwork. Inside an
  // element the markup gives another color, the artwork's color is written too, as the markup
  // cannot hand the artwork's back; such a paint no longer tints. `own.color` is the color the
  // markup gives the element, unset while that is the artwork's.
  const tints = takesArtworkColor(element, artwork) && inherited.color === undefined
  own.color = tints ? undefined : (style?.color ?? inherited.color)
  if (!tints && style?.color && style.color !== inherited.color) paint.color = style.color
  return {
    ...withStyle(element, paint),
    children: element.children.map((child) =>
      child.type === 'element' ? withComputedPaint(child, own, artwork) : child
    )
  }
}

/**
 * An element with `declarations` added to its parsed inline style, which the serializer writes
 * in place of its `style` attribute. Both runtimes parse a `style` attribute into `inlineStyle`,
 * so an element without one had no style to keep.
 */
function withStyle(element: DesignElement, declarations: Record<string, string>): DesignElement {
  if (isEmptyObject(declarations)) return element
  return { ...element, inlineStyle: { ...element.inlineStyle, ...declarations } }
}
