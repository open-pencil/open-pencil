import type { Fill, GradientStop } from '@open-pencil/scene-graph'
import { parseColor } from '@open-pencil/scene-graph/color'
/**
 * Parse SVG <linearGradient>/<radialGradient> defs and resolve `fill="url(#id)"`
 * references into scene-graph gradient fills.
 *
 * Raster vectorizers (Recraft, fal) emit shaded regions as gradients rather than
 * flat colors. Without this, those paths fall back to the default solid color
 * (black). Gradient geometry is given in userSpaceOnUse viewBox coordinates; we
 * map the endpoints through the same transform pipeline as the path data, then
 * normalize into each node's bounding box and build the transform in Figma's convention
 * (see geometry/gradient).
 */
import { parseCSSURLReferences, parseFragmentReference } from '@open-pencil/scene-graph/css'
import {
  ellipticalGradientTransform,
  linearGradientTransformFromAxes
} from '@open-pencil/scene-graph/gradient'
import type { Color, Rect, Vector } from '@open-pencil/scene-graph/primitives'

import { inlineStyles, opacityValue } from '#core/icons/svg/presentation'
import { parseSVGDocument } from '#core/io/formats/svg/document'

import { mapSVGPointToViewport, transformSVGPoint, type SVGViewportMapping } from './transform'

interface RawStop {
  offset: number
  color: Color
}

interface ParsedGradient {
  kind: 'linear' | 'radial'
  units: 'userSpaceOnUse' | 'objectBoundingBox'
  transform: string | null
  stops: RawStop[]
  // linear
  x1: number
  y1: number
  x2: number
  y2: number
  // radial
  cx: number
  cy: number
  r: number
}

/** Minimal structural view of the parsed XML nodes we read (DOM-compatible). */
export interface SVGQueryable {
  getElementsByTagName(name: string): ArrayLike<SVGElementLike>
}
interface SVGElementLike extends SVGQueryable {
  getAttribute(name: string): string | null
}

/** Coordinate value: bare number (userSpaceOnUse) or percent/fraction (objectBoundingBox). */
function coord(value: string | null, fallback: number): number {
  if (value == null) return fallback
  const trimmed = value.trim()
  const n = Number.parseFloat(trimmed)
  if (!Number.isFinite(n)) return fallback
  return trimmed.endsWith('%') ? n / 100 : n
}

function readStops(gradient: SVGElementLike): RawStop[] {
  const stops: RawStop[] = []
  const stopEls = Array.from(gradient.getElementsByTagName('stop'))
  let offset = 0
  for (const stop of stopEls) {
    // SVG raises decreasing offsets to the previous one, preserving color order at hard edges.
    offset = Math.min(1, Math.max(offset, coord(stop.getAttribute('offset'), 0)))
    // A stop's inline style wins over its attributes, as for any presentation attribute.
    const styles = inlineStyles(stop)
    const color = parseColor(
      styles.get('stop-color') ?? stop.getAttribute('stop-color') ?? '#000000'
    )
    // A number or a percentage, which scales the alpha the color has, as SVG draws it.
    color.a *= opacityValue(styles.get('stop-opacity') ?? stop.getAttribute('stop-opacity'))
    stops.push({ offset, color })
  }
  return stops
}

/** The gradients an SVG defines, by `id`. */
export type SVGGradients = ReadonlyMap<string, ParsedGradient>

/** The `id` a gradient's `href` or `xlink:href` names, or null. */
function hrefId(element: SVGElementLike): string | null {
  const href = (element.getAttribute('href') ?? element.getAttribute('xlink:href'))?.trim()
  return parseFragmentReference(href)
}

/**
 * Parse every gradient def into a lookup by id, via an XML/DOM parse (no hand-rolled markup
 * parsing). A gradient takes the attributes and stops it leaves out from the gradient its `href`
 * names, as SVG does. Takes markup or an already parsed root; malformed markup gives no
 * gradients, so its paths fall back to solid fills.
 */
export function parseSVGGradients(svg: string | SVGQueryable): Map<string, ParsedGradient> {
  const map = new Map<string, ParsedGradient>()
  const doc: SVGQueryable | null = typeof svg === 'string' ? parseSVGDocument(svg) : svg
  if (!doc) return map

  const elements = new Map<string, { kind: ParsedGradient['kind']; element: SVGElementLike }>()
  for (const kind of ['linear', 'radial'] as const) {
    for (const element of Array.from(doc.getElementsByTagName(`${kind}Gradient`))) {
      const id = element.getAttribute('id')
      if (id && !elements.has(id)) elements.set(id, { kind, element })
    }
  }

  for (const [id, { kind, element }] of elements) {
    // The element and the gradients its href leads to, nearest first; a cycle ends the chain.
    const chain = [element]
    for (let next = hrefId(element); next;) {
      const target = elements.get(next)?.element
      if (!target || chain.includes(target)) break
      chain.push(target)
      next = hrefId(target)
    }
    const attribute = (name: string) =>
      chain.find((link) => link.getAttribute(name) !== null)?.getAttribute(name) ?? null
    const stopsFrom = chain.find((link) => link.getElementsByTagName('stop').length > 0)
    // SVG default gradientUnits is objectBoundingBox; vectorizers (Recraft/fal)
    // set userSpaceOnUse explicitly.
    const units =
      attribute('gradientUnits') === 'userSpaceOnUse' ? 'userSpaceOnUse' : 'objectBoundingBox'
    map.set(id, {
      kind,
      units,
      transform: attribute('gradientTransform'),
      stops: stopsFrom ? readStops(stopsFrom) : [],
      x1: coord(attribute('x1'), 0),
      y1: coord(attribute('y1'), 0),
      x2: coord(attribute('x2'), units === 'objectBoundingBox' ? 1 : 0),
      y2: coord(attribute('y2'), 0),
      cx: coord(attribute('cx'), 0.5),
      cy: coord(attribute('cy'), 0.5),
      r: coord(attribute('r'), 0.5)
    })
  }
  return map
}

function gradientIdFromFill(fill: string | null): string | null {
  return parseCSSURLReferences(fill ?? undefined).at(0) ?? null
}

function gradientStops(stops: RawStop[]): GradientStop[] {
  return stops.map((s) => ({ color: s.color, position: s.offset }))
}

/**
 * Build a scene-graph gradient Fill for `fill="url(#id)"`, with its transform
 * expressed in the path's normalized bounding-box space (`nodeBounds` in the same
 * bounds-pixel space as the parsed network).
 */
export function resolveGradientFill(
  fillRef: string | null,
  gradients: SVGGradients,
  elementTransform: string | null,
  viewport: SVGViewportMapping,
  nodeBounds: Rect
): Fill | null {
  const id = gradientIdFromFill(fillRef)
  if (!id) return null
  const grad = gradients.get(id)
  if (!grad || grad.stops.length === 0) return null
  if (nodeBounds.width <= 0 || nodeBounds.height <= 0) return null

  const toLocal = (px: number, py: number): Vector => {
    let mapped: Vector
    if (grad.units === 'objectBoundingBox') {
      // The gradient's own transform works in bounding-box units here.
      const box = transformSVGPoint(px, py, grad.transform)
      mapped = {
        x: nodeBounds.x + box.x * nodeBounds.width,
        y: nodeBounds.y + box.y * nodeBounds.height
      }
    } else {
      mapped = mapSVGPointToViewport(px, py, elementTransform, grad.transform, viewport)
    }
    return {
      x: (mapped.x - nodeBounds.x) / nodeBounds.width,
      y: (mapped.y - nodeBounds.y) / nodeBounds.height
    }
  }

  const baseColor = grad.stops[0].color
  const stops = gradientStops(grad.stops)

  if (grad.kind === 'radial') {
    const center = toLocal(grad.cx, grad.cy)
    const edgeX = toLocal(grad.cx + grad.r, grad.cy)
    const edgeY = toLocal(grad.cx, grad.cy + grad.r)
    const transform = ellipticalGradientTransform(center, edgeX, edgeY)
    return {
      type: 'GRADIENT_RADIAL',
      color: baseColor,
      opacity: 1,
      visible: true,
      gradientStops: stops,
      gradientTransform: transform
    }
  }

  const start = toLocal(grad.x1, grad.y1)
  const end = toLocal(grad.x2, grad.y2)
  // SVG bands run square to the line in the gradient's own units; mapping a square step through
  // the same transforms keeps them where SVG draws them.
  const acrossEnd = toLocal(grad.x1 - (grad.y2 - grad.y1), grad.y1 + (grad.x2 - grad.x1))
  const transform = linearGradientTransformFromAxes(start, end, {
    x: acrossEnd.x - start.x,
    y: acrossEnd.y - start.y
  })
  return {
    type: 'GRADIENT_LINEAR',
    color: baseColor,
    opacity: 1,
    visible: true,
    gradientStops: stops,
    gradientTransform: transform
  }
}
