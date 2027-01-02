import type { Element } from '@xmldom/xmldom'

import { dimension } from '@open-pencil/scene-graph/css'
import { parseSVGViewBoxValue } from '@open-pencil/scene-graph/parse-path'
import type { Rect, Size } from '@open-pencil/scene-graph/primitives'

import { parseSVGDocument } from './document'

function rootElement(svg: string): Element | null {
  return parseSVGDocument(svg)?.documentElement ?? null
}

export function parseSVGViewBox(svg: string): Rect | null {
  return parseSVGViewBoxValue(rootElement(svg)?.getAttribute('viewBox') ?? null)
}

/** CSS pixels in one of each absolute length unit (CSS Values 4 §6.2); a bare number is pixels. */
const PIXELS_PER_UNIT: Readonly<Record<string, number>> = {
  '': 1,
  px: 1,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
  pt: 96 / 72,
  pc: 16
}

/** A length as CSS pixels, or null for a percentage or a unit relative to a font or a page. */
export function absolutePixels({ number, unit }: { number: number; unit: string }): number | null {
  return Object.hasOwn(PIXELS_PER_UNIT, unit) ? number * PIXELS_PER_UNIT[unit] : null
}

/**
 * A root `width` or `height` as CSS pixels: absolute lengths convert, and a percentage or a length
 * relative to a font, which only a page can resolve, gives the SVG no size of its own on that side.
 */
function parseSVGDimension(root: Element | null, attribute: string): number | null {
  const length = dimension(root?.getAttribute(attribute)?.trim() ?? '')
  const pixels = length && absolutePixels(length)
  return pixels !== null && Number.isFinite(pixels) && pixels > 0 ? pixels : null
}

/**
 * The size an SVG picture is drawn at in `box` when CSS sizes it `auto`, as a background or a
 * mask (CSS Images 3 §5.2): its own `width` and `height`; with only a `viewBox`, which gives it a
 * ratio and no size, as large as fits in the box at that ratio; with neither, the box.
 */
export function svgPictureSize(svg: string, box: Size): Size {
  const root = rootElement(svg)
  const width = parseSVGDimension(root, 'width')
  const height = parseSVGDimension(root, 'height')
  const viewBox = parseSVGViewBoxValue(root?.getAttribute('viewBox') ?? null)
  const ratio = viewBox ? viewBox.width / viewBox.height : null
  if (width && height) return { width, height }
  if (width && ratio) return { width, height: width / ratio }
  if (height && ratio) return { width: height * ratio, height }
  if (!ratio) return { width: width ?? box.width, height: height ?? box.height }
  const scale = Math.min(box.width / ratio, box.height)
  return { width: scale * ratio, height: scale }
}

export function parseSVGSize(svg: string, fallback: Size = { width: 24, height: 24 }): Size {
  const root = rootElement(svg)
  const viewBox = parseSVGViewBoxValue(root?.getAttribute('viewBox') ?? null)
  const width = parseSVGDimension(root, 'width')
  const height = parseSVGDimension(root, 'height')
  if (width && height) return { width, height }
  if (viewBox) return { width: viewBox.width, height: viewBox.height }
  return fallback
}

/** The root `<svg>` element's `id`. */
export function svgRootId(svg: string): string | null {
  return rootElement(svg)?.getAttribute('id') || null
}

/** Whether text is an SVG document, such as markup copied from a code editor or Figma's Copy as SVG. */
export function isSVGMarkup(text: string): boolean {
  if (
    !/^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*(?:<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(text)
  ) {
    return false
  }
  return (rootElement(text)?.localName ?? '') === 'svg'
}
