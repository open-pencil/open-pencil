import type { Element } from '@xmldom/xmldom'

import type { Size } from '@open-pencil/scene-graph/primitives'

import { coordinate } from './lengths'

export const SHAPE_NAMES = new Set([
  'path',
  'circle',
  'ellipse',
  'rect',
  'line',
  'polygon',
  'polyline'
])

/** What a percentage of neither axis, such as a radius, refers to (SVG 2 §8.9). */
function diagonal({ width, height }: Partial<Size>): number | undefined {
  return width === undefined || height === undefined
    ? undefined
    : Math.hypot(width, height) / Math.SQRT2
}

function circleToD(element: Element, viewport: Partial<Size>): string | null {
  const cx = coordinate(element, 'cx', viewport.width)
  const cy = coordinate(element, 'cy', viewport.height)
  const r = coordinate(element, 'r', diagonal(viewport))
  return r > 0
    ? `M${cx - r},${cy}A${r},${r},0,1,0,${cx + r},${cy}A${r},${r},0,1,0,${cx - r},${cy}Z`
    : null
}

function ellipseToD(element: Element, viewport: Partial<Size>): string | null {
  const cx = coordinate(element, 'cx', viewport.width)
  const cy = coordinate(element, 'cy', viewport.height)
  const rx = coordinate(element, 'rx', viewport.width)
  const ry = coordinate(element, 'ry', viewport.height)
  return rx > 0 && ry > 0
    ? `M${cx - rx},${cy}A${rx},${ry},0,1,0,${cx + rx},${cy}A${rx},${ry},0,1,0,${cx - rx},${cy}Z`
    : null
}

function rectToD(element: Element, viewport: Partial<Size>): string | null {
  const x = coordinate(element, 'x', viewport.width)
  const y = coordinate(element, 'y', viewport.height)
  const width = coordinate(element, 'width', viewport.width)
  const height = coordinate(element, 'height', viewport.height)
  if (width <= 0 || height <= 0) return null
  const rx = Math.min(coordinate(element, 'rx', viewport.width), width / 2)
  const ry = Math.min(coordinate(element, 'ry', viewport.height, rx), height / 2)
  if (rx > 0 || ry > 0) {
    const arcX = rx || ry
    const arcY = ry || rx
    return `M${x + arcX},${y}H${x + width - arcX}A${arcX},${arcY},0,0,1,${x + width},${y + arcY}V${y + height - arcY}A${arcX},${arcY},0,0,1,${x + width - arcX},${y + height}H${x + arcX}A${arcX},${arcY},0,0,1,${x},${y + height - arcY}V${y + arcY}A${arcX},${arcY},0,0,1,${x + arcX},${y}Z`
  }
  return `M${x},${y}H${x + width}V${y + height}H${x}Z`
}

function pointsToD(element: Element, close: boolean): string | null {
  const points = element.getAttribute('points')
  if (!points) return null
  const values = points
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  if (values.length < 4 || values.length % 2 !== 0) return null
  let path = `M${values[0]},${values[1]}`
  for (let index = 2; index < values.length; index += 2) {
    path += `L${values[index]},${values[index + 1]}`
  }
  return close ? `${path}Z` : path
}

/**
 * The path data of a shape element other than `<path>`, its percentages taking `viewport`; null
 * when it draws nothing.
 */
export function shapeToD(
  tagName: string,
  element: Element,
  viewport: Partial<Size>
): string | null {
  switch (tagName) {
    case 'circle':
      return circleToD(element, viewport)
    case 'ellipse':
      return ellipseToD(element, viewport)
    case 'rect':
      return rectToD(element, viewport)
    case 'line':
      return `M${coordinate(element, 'x1', viewport.width)},${coordinate(element, 'y1', viewport.height)}L${coordinate(element, 'x2', viewport.width)},${coordinate(element, 'y2', viewport.height)}`
    case 'polygon':
      return pointsToD(element, true)
    case 'polyline':
      return pointsToD(element, false)
    default:
      return null
  }
}
