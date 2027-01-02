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

/** A plain number, or a percentage as a fraction, as `scale` and `opacity` take them; else null. */
export function parseCSSFraction(value: string | null | undefined): number | null {
  const parsed = dimension(value?.trim() ?? '')
  if (!parsed) return null
  if (parsed.unit === '%') return parsed.number / 100
  return parsed.unit === '' ? parsed.number : null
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
