import { compact } from 'es-toolkit'
import valueParser, { type Node } from 'postcss-value-parser'
import { decode, parsePath } from 'ufo'

import { tryParseColor } from '../color'
import type { Color } from '../primitives'
import type { ColorProfile } from '../types'

/** A CSS dimension's number and lowercase unit, or null. */
export function dimension(value: string): { number: number; unit: string } | null {
  const parsed = valueParser.unit(value)
  if (!parsed) return null
  const number = Number(parsed.number)
  return Number.isFinite(number) ? { number, unit: parsed.unit.toLowerCase() } : null
}

/** Pixels in a rem, as browsers use by default. */
const ROOT_FONT_SIZE = 16

/**
 * A CSS number in pixels: unitless, `px`, or `rem`. Null for `auto`, for units that depend on
 * what the value applies to (`%`, `em`, `vh`), and for anything that is not a number.
 */
export function parseCSSNumber(value: string | undefined): number | null {
  if (!value) return null
  const dimension = valueParser.unit(value.trim())
  if (!dimension) return null
  const number = Number(dimension.number)
  if (!Number.isFinite(number)) return null
  switch (dimension.unit.toLowerCase()) {
    case '':
    case 'px':
      return number
    case 'rem':
      return number * ROOT_FONT_SIZE
    default:
      return null
  }
}

/** A CSS color that paints something, as components in `profile`; null for an invalid or transparent one. */
export function parseCSSColor(
  value: string | undefined,
  profile: ColorProfile = 'srgb'
): Color | null {
  if (!value) return null
  const color = tryParseColor(value.trim(), profile)
  return color && color.a > 0 ? color : null
}

/**
 * The layers of a comma-separated CSS list, such as `box-shadow` or `background-image`, split at
 * its top-level commas, each without its spaces and comments.
 */
export function cssLayerNodes(nodes: readonly Node[]): Node[][] {
  const layers: Node[][] = []
  let current: Node[] = []
  for (const node of nodes) {
    if (node.type === 'div' && node.value === ',') {
      layers.push(current)
      current = []
    } else if (node.type !== 'space' && node.type !== 'comment') {
      current.push(node)
    }
  }
  layers.push(current)
  return layers
}

/** A letter, a digit or a combining mark that ends the text, whole when it takes two code units. */
const WORD_END = /[\p{L}\p{N}\p{M}]$/u
const NAME_CHARACTER = /[\w-]/

/**
 * An inline `style` with each apostrophe inside a word replaced by a letter, so offsets stay those
 * of `css`. An apostrophe that directly follows a letter or a digit outside a string or a comment
 * is a letter, as in draw.io's unquoted `O'Reilly`, which `parseCSSFontFamily` reads too, not the
 * start of a string that takes the declarations after it.
 */
function withoutWordApostrophes(css: string): string {
  let result = ''
  let quote = ''
  let index = 0
  const copyTo = (end: number) => {
    result += css.slice(index, end)
    index = end
  }
  while (index < css.length) {
    const character = css.charAt(index)
    const urlEnd = quote ? -1 : unquotedURLEnd(css, index)
    if (character === '\\') {
      copyTo(index + 2)
    } else if (quote) {
      if (character === quote) quote = ''
      copyTo(index + 1)
    } else if (css.startsWith('/*', index)) {
      const end = css.indexOf('*/', index + 2)
      copyTo(end === -1 ? css.length : end + 2)
    } else if (urlEnd !== -1) {
      copyTo(urlEnd)
    } else if (character === "'" && WORD_END.test(css.slice(Math.max(0, index - 2), index))) {
      result += '_'
      index++
    } else {
      if (character === '"' || character === "'") quote = character
      copyTo(index + 1)
    }
  }
  return result
}

/**
 * Where the unquoted `url(...)` that starts at `index` ends, or -1 when none starts there. Its
 * address is opaque, so a `/*` or a quote inside it opens nothing.
 */
function unquotedURLEnd(css: string, index: number): number {
  if (css.slice(index, index + 4).toLowerCase() !== 'url(') return -1
  if (index > 0 && NAME_CHARACTER.test(css.charAt(index - 1))) return -1
  let end = index + 4
  while (CSS_WHITESPACE.has(css.charAt(end))) end++
  if (css.charAt(end) === '"' || css.charAt(end) === "'") return -1
  while (end < css.length && css.charAt(end) !== ')') end += css.charAt(end) === '\\' ? 2 : 1
  return Math.min(end + 1, css.length)
}

/**
 * The declarations of an inline `style`, in order, each with its property and value as written. A
 * semicolon inside a string or a function, such as a data URL's, ends no declaration.
 */
export function parseCSSDeclarations(css: string): [property: string, value: string][] {
  const declarations = ['']
  for (const node of valueParser(withoutWordApostrophes(css)).nodes) {
    // Copied from the source, as stringifying a function recurses through what it nests. A comment
    // leaves a space, since what stands on either side of it are two tokens.
    const text = node.type === 'comment' ? ' ' : css.slice(node.sourceIndex, node.sourceEndIndex)
    const [rest, ...next] = node.type === 'word' ? text.split(';') : [text]
    declarations[declarations.length - 1] += rest
    for (const part of next) declarations.push(part)
  }
  return declarations.flatMap((declaration): [string, string][] => {
    const colon = declaration.indexOf(':')
    const property = trimCSSWhitespace(declaration.slice(0, colon))
    const value = trimCSSWhitespace(declaration.slice(colon + 1))
    return colon > 0 && property && value ? [[property, value]] : []
  })
}

/** The layers of a comma-separated CSS list as text, each its parts joined by single spaces. */
export function splitCSSLayers(value: string): string[] {
  return cssLayerNodes(valueParser(value).nodes).map((layer) =>
    layer.map((node) => valueParser.stringify(node)).join(' ')
  )
}

/** The space-separated parts of a CSS value, keeping functions such as `rgb(0, 0, 0)` whole. */
export function splitCSSValue(value: string): string[] {
  return valueParser(value)
    .nodes.filter((node) => node.type !== 'space' && node.type !== 'comment')
    .map((node) => valueParser.stringify(node))
}

/**
 * The id of the element a reference points to in its own document, as `href="#mark"` and
 * `url(#clip)` point, decoded; null for a reference to another file or without a fragment.
 */
export function parseFragmentReference(reference: string | null | undefined): string | null {
  if (!reference) return null
  const { pathname, search, hash } = parsePath(reference.trim())
  if (pathname || search || hash.length < 2) return null
  return decode(hash.slice(1))
}

/** Calls `visit` with what each `url()` in CSS text points at, quoted or not, and where it is. */
function walkCSSURLs(
  css: string,
  visit: (url: string, place: { start: number; end: number }) => void
): void {
  valueParser(css).walk((node) => {
    if (node.type !== 'function' || node.value.toLowerCase() !== 'url') return true
    const target = node.nodes.at(0)?.value
    if (target) visit(target, { start: node.sourceIndex, end: node.sourceEndIndex })
    return false
  })
}

/** What each `url()` in a CSS value points at, quoted or not, such as an image's data URL. */
export function parseCSSURLs(value: string | undefined): string[] {
  const urls: string[] = []
  if (value) walkCSSURLs(value, (url) => urls.push(url))
  return urls
}

/**
 * CSS text, a value or a whole stylesheet, with each `url()` replaced by the CSS `replace` gives
 * for what it points at, or kept where that is undefined. The text around them stays as written.
 */
export function replaceCSSURLs(css: string, replace: (url: string) => string | undefined): string {
  const parts: string[] = []
  let kept = 0
  walkCSSURLs(css, (url, { start, end }) => {
    const replacement = replace(url)
    if (replacement === undefined) return
    parts.push(css.slice(kept, start), replacement)
    kept = end
  })
  return parts.join('') + css.slice(kept)
}

/**
 * What a paint written as `url(#id) fallback` falls back to when its reference cannot be used:
 * the value without its `url()`, or undefined when nothing follows it, which paints nothing.
 */
export function parsePaintFallback(value: string): string | undefined {
  const rest = valueParser
    .stringify(
      valueParser(value).nodes.filter(
        (node) => node.type !== 'function' || node.value.toLowerCase() !== 'url'
      )
    )
    .trim()
  return rest || undefined
}

/**
 * The ids a CSS value points at with local `url(#id)` references, as `clip-path`, `mask`,
 * `filter`, and SVG paints do, quoted or not.
 */
export function parseCSSURLReferences(value: string | undefined): string[] {
  return compact(parseCSSURLs(value).map(parseFragmentReference))
}

const CSS_WHITESPACE = new Set([' ', '\t', '\n', '\f', '\r'])

/**
 * `value` without the whitespace CSS skips at either end: space, tab, and line breaks. Other
 * spaces, such as a non-breaking one, and a space a backslash escapes are part of the value, as
 * CSS reads them. It scans in from each end once, so whitespace inside a long value costs nothing.
 */
export function trimCSSWhitespace(value: string): string {
  let start = 0
  let end = value.length
  while (start < end && CSS_WHITESPACE.has(value.charAt(start))) start++
  while (end > start && CSS_WHITESPACE.has(value.charAt(end - 1))) end--
  // A backslash escapes the whitespace after it, which is then part of the value.
  if (end < value.length && escapes(value, end)) end++
  return value.slice(start, end)
}

/** Whether the character at `index` follows an unescaped backslash. */
function escapes(value: string, index: number): boolean {
  let backslashes = 0
  while (index - backslashes > 0 && value.charAt(index - backslashes - 1) === '\\') backslashes++
  return backslashes % 2 === 1
}
