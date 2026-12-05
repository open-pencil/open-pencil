import { XMLSerializer, type Element, type Node } from '@xmldom/xmldom'
import { pick } from 'es-toolkit'

import type { DesignElement, DesignNode } from '@open-pencil/dom-css'
import type { HTMLEngine } from '@open-pencil/html-engine'
import { computeStylesSync } from '@open-pencil/html-engine/styles'

import { inlineStyles, isElement } from '#core/icons/svg/presentation'
import { parseSVGDocument } from '#core/io/formats/svg/document'

import { artworkColor, SVG_STYLE_PROPERTIES, withComputedPaint } from './computed'

// The engine computes CSS text-anchor but misses its SVG presentation attribute. Put these
// hints in the first layer so even the SVG's lowest-priority author layer can override them.
const TEXT_ANCHOR_HINTS = `@layer {
${['start', 'middle', 'end', 'initial']
  .map((value) => `  :where([text-anchor~="${value}" i]) { text-anchor: ${value} }`)
  .join('\n')}
}`

function isStylesheet(element: Element): boolean {
  return element.localName === 'style'
}

/** The `<style>` elements of an SVG, in document order. */
function stylesheets(root: Element): Element[] {
  return Array.from(root.getElementsByTagName('*')).filter(isStylesheet)
}

/** Whether SVG markup holds a `<style>` element, whose rules only a CSS engine applies. */
export function hasStylesheet(markup: string): boolean {
  const root = parseSVGDocument(markup)?.documentElement
  return root ? stylesheets(root).length > 0 : false
}

/**
 * An SVG element as the engine lays it out: its attributes, inline style, elements, and text, its
 * `<style>` elements in place, so the engine applies them and selectors that count siblings match.
 */
function designElement(element: Element): DesignElement {
  const attrs = Object.fromEntries(
    Array.from(element.attributes, (attribute) => [attribute.name, attribute.value])
  )
  const children = Array.from(element.childNodes).flatMap((child: Node): DesignNode[] => {
    if (isElement(child)) return [designElement(child)]
    const text = child.nodeType === child.TEXT_NODE || child.nodeType === child.CDATA_SECTION_NODE
    return text && child.nodeValue ? [{ type: 'text', text: child.nodeValue }] : []
  })
  const inline = inlineStyles(element)
  const inlineStyle = inline.size > 0 ? Object.fromEntries(inline) : undefined
  return { type: 'element', tagName: element.nodeName, attrs, inlineStyle, children }
}

/** Writes each element's styles into its `style`, beside the declarations it had there. */
function writeStyles(element: Element, styled: DesignElement): void {
  if (styled.inlineStyle) {
    const declarations = new Map([...inlineStyles(element), ...Object.entries(styled.inlineStyle)])
    element.setAttribute(
      'style',
      Array.from(declarations, ([name, value]) => `${name}: ${value}`).join('; ')
    )
  }
  // The styled children are the element's, in order, with any content CSS generated among them.
  const styledChildren = styled.children.filter((child) => child.type === 'element')
  let next = 0
  for (const child of Array.from(element.childNodes).filter(isElement)) {
    while (next < styledChildren.length && styledChildren[next].tagName !== child.nodeName) next++
    if (next === styledChildren.length) return
    writeStyles(child, styledChildren[next])
    next++
  }
}

/**
 * SVG markup with what its `<style>` sheets give each element written into its `style`, as a
 * browser cascades them over its presentation attributes, and the sheets removed, so an import
 * that reads attributes and inline styles draws what they draw, and applies them only once.
 * Markup without stylesheets, or that does not parse, is returned as it is. `engine` styles at once and fetches nothing, so a sheet's `@import` is left
 * out (`computeStylesSync`).
 */
export function withStylesheetStyles(markup: string, engine: HTMLEngine): string {
  const parsed = parseSVGDocument(markup)
  const root = parsed?.documentElement
  if (!parsed || !root || stylesheets(root).length === 0) return markup
  // An element around the SVG computes what the SVG inherits, so only what it sets is written. It
  // keeps the initial values whatever the SVG's rules match, so what they give the SVG differs.
  const wrapper: DesignElement = {
    type: 'element',
    tagName: 'div',
    attrs: {},
    inlineStyle: Object.fromEntries(
      [...SVG_STYLE_PROPERTIES, 'color'].map((property) => [property, 'initial !important'])
    ),
    children: [designElement(root)]
  }
  const page = computeStylesSync(
    engine,
    { type: 'document', children: [wrapper] },
    TEXT_ANCHOR_HINTS
  )
  const around = page.children.at(0)
  const svg =
    around?.type === 'element'
      ? around.children.find((child) => child.type === 'element' && child.tagName === root.nodeName)
      : undefined
  if (around?.type !== 'element' || svg?.type !== 'element') return markup
  const inherited = pick(around.computedStyle ?? {}, SVG_STYLE_PROPERTIES)
  // The artwork's color is the page's, so a color the SVG's own rules give it is written, and
  // its `currentColor` paints take it.
  writeStyles(root, withComputedPaint(svg, inherited, artworkColor(around)))
  // What the sheets give each element is in its `style` now, so importing it again applies none.
  for (const sheet of stylesheets(root)) sheet.parentNode?.removeChild(sheet)
  return new XMLSerializer().serializeToString(parsed)
}
