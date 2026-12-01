import { XMLSerializer, type Element, type Node } from '@xmldom/xmldom'
import { pick } from 'es-toolkit'

import type { DesignElement, DesignNode } from '@open-pencil/dom-css'
import type { HTMLEngine } from '@open-pencil/html-engine'
import { computeStylesSync } from '@open-pencil/html-engine/styles'

import { inlineStyles, isElement } from '#core/icons/svg/presentation'
import { parseSVGDocument } from '#core/io/formats/svg/document'

import { artworkColor, SVG_STYLE_PROPERTIES, withComputedPaint } from './computed'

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

/** The elements an element holds that draw or group, its stylesheets left out. */
function styledChildren(element: Element): Element[] {
  return Array.from(element.childNodes)
    .filter(isElement)
    .filter((child) => !isStylesheet(child))
}

/** An SVG element as the engine lays it out: its attributes, elements, and text. */
function designElement(element: Element): DesignElement {
  const attrs = Object.fromEntries(
    Array.from(element.attributes, (attribute) => [attribute.name, attribute.value])
  )
  const children = Array.from(element.childNodes).flatMap((child: Node): DesignNode[] => {
    if (isElement(child)) return isStylesheet(child) ? [] : [designElement(child)]
    const text = child.nodeType === child.TEXT_NODE || child.nodeType === child.CDATA_SECTION_NODE
    return text && child.nodeValue ? [{ type: 'text', text: child.nodeValue }] : []
  })
  return { type: 'element', tagName: element.nodeName, attrs, children }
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
  const children = styled.children.filter((child) => child.type === 'element')
  styledChildren(element).forEach((child, index) => {
    const match = children.at(index)
    if (match?.tagName === child.nodeName) writeStyles(child, match)
  })
}

/**
 * SVG markup with what its `<style>` sheets give each element written into its `style`, as a
 * browser cascades them over its presentation attributes, so an import that reads attributes and
 * inline styles draws what they draw. Markup without stylesheets, or that does not parse, is
 * returned as it is. `engine` styles at once and fetches nothing, so a sheet's `@import` is left
 * out (`computeStylesSync`).
 */
export function withStylesheetStyles(markup: string, engine: HTMLEngine): string {
  const parsed = parseSVGDocument(markup)
  const root = parsed?.documentElement
  const sheets = root ? stylesheets(root) : []
  if (!parsed || !root || sheets.length === 0) return markup
  const cssText = sheets.map((sheet) => sheet.textContent ?? '').join('\n')
  // A plain element around the SVG computes what the SVG inherits, so only what it sets is written.
  const page = computeStylesSync(
    engine,
    {
      type: 'document',
      children: [{ type: 'element', tagName: 'div', attrs: {}, children: [designElement(root)] }]
    },
    cssText
  )
  const around = page.children.at(0)
  const svg = around?.type === 'element' ? around.children.at(0) : undefined
  if (around?.type !== 'element' || svg?.type !== 'element') return markup
  const inherited = pick(around.computedStyle ?? {}, SVG_STYLE_PROPERTIES)
  writeStyles(root, withComputedPaint(svg, inherited, artworkColor(svg)))
  return new XMLSerializer().serializeToString(parsed)
}
