import { string, tokenize, tokenTypes, url } from 'css-tree'
import { mapValues } from 'es-toolkit/object'
import { trimEnd } from 'es-toolkit/string'

import type { DesignDocument, DesignElement, DesignNode } from '../types'

/**
 * `address` in full, resolved against `baseURL`. A reference into the page itself, such as
 * `#clip`, stays one, and an address that cannot be read stays as written.
 */
function fullAddress(address: string, baseURL: string): string {
  const reference = address.trim()
  if (reference === '' || reference.startsWith('#') || !URL.canParse(reference, baseURL)) {
    return address
  }
  return new URL(reference, baseURL).href
}

/** The CSS functions whose strings are addresses; in any other, such as `format()`, they are not. */
const ADDRESS_FUNCTIONS = new Set(['url(', 'src(', 'image-set(', '-webkit-image-set('])

/**
 * CSS, a stylesheet or a declaration's value, with every address it names in full: each `url()`,
 * and the strings that `@import` and `image-set()` take. Everything else stays as written, syntax
 * the tokenizer's grammar does not know included.
 */
export function resolveCSSAddresses(css: string, baseURL: string): string {
  let resolved = ''
  let copied = 0
  let importing = false
  // The functions and brackets open around the token, innermost last.
  const open: string[] = []
  const replace = (start: number, end: number, text: string) => {
    resolved += css.slice(copied, start) + text
    copied = end
  }
  tokenize(css, (type, start, end) => {
    if (type === tokenTypes.WhiteSpace || type === tokenTypes.Comment) return
    const text = css.slice(start, end)
    const importTarget = importing
    importing = type === tokenTypes.AtKeyword && text.toLowerCase() === '@import'
    if (type === tokenTypes.Function) open.push(text.toLowerCase())
    else if (type === tokenTypes.LeftParenthesis) open.push(text)
    else if (type === tokenTypes.RightParenthesis) open.pop()
    else if (type === tokenTypes.Url) {
      replace(start, end, url.encode(fullAddress(url.decode(text), baseURL)))
    } else if (type === tokenTypes.String) {
      if (!importTarget && !ADDRESS_FUNCTIONS.has(open.at(-1) ?? '')) return
      replace(start, end, string.encode(fullAddress(string.decode(text), baseURL)))
    }
  })
  return resolved + css.slice(copied)
}

/**
 * One candidate of a `srcset`: its address, which runs to the next whitespace, and its size, which
 * runs to the next comma. An address that ends in a comma has no size.
 */
const SRCSET_CANDIDATE = /([^\s,]\S*)((?<!,)\s[^,]*)?/g

function resolveSrcset(srcset: string, baseURL: string): string {
  return srcset.replace(SRCSET_CANDIDATE, (_, run: string, size = '') => {
    const address = trimEnd(run, ',')
    return `${fullAddress(address, baseURL)}${run.slice(address.length)}${size}`
  })
}

/** The elements whose `href` names a picture or shape they draw, rather than a place to go. */
const DRAWN_REFERENCES = new Set(['image', 'use', 'feimage'])

function resolveAttribute(tagName: string, name: string, value: string, baseURL: string): string {
  switch (name) {
    case 'src':
    case 'poster':
    case 'background':
      return fullAddress(value, baseURL)
    case 'srcset':
      return resolveSrcset(value, baseURL)
    case 'style':
      return resolveCSSAddresses(value, baseURL)
    case 'href':
    case 'xlink:href':
      return DRAWN_REFERENCES.has(tagName) ? fullAddress(value, baseURL) : value
    default:
      return value
  }
}

function resolveElement(element: DesignElement, baseURL: string): DesignElement {
  const tagName = element.tagName.toLowerCase()
  return {
    ...element,
    attrs: mapValues(element.attrs, (value, name) =>
      resolveAttribute(tagName, name.toLowerCase(), value, baseURL)
    ),
    inlineStyle:
      element.inlineStyle &&
      mapValues(element.inlineStyle, (value) => resolveCSSAddresses(value, baseURL)),
    children: resolveNodes(element.children, baseURL)
  }
}

function resolveNodes(nodes: readonly DesignNode[], baseURL: string): DesignNode[] {
  return nodes.map((node) => (node.type === 'element' ? resolveElement(node, baseURL) : node))
}

/**
 * A page's document with the address of every file its elements load in full, so it shows them
 * wherever it is laid out. A `<base>` element would do the same, but the content security policy
 * of the page that lays it out, such as the desktop app's, may refuse one.
 */
export function resolveDocumentAddresses(
  document: DesignDocument,
  baseURL: string
): DesignDocument {
  return { ...document, children: resolveNodes(document.children, baseURL) }
}
