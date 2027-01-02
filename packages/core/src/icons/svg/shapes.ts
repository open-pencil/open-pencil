import type { Element } from '@xmldom/xmldom'
import svgpath from 'svgpath'

import type { Rect, Size } from '@open-pencil/scene-graph/primitives'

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

/** A rectangle as path data. */
export function rectPath({ x, y, width, height }: Rect): string {
  return `M${x},${y}H${x + width}V${y + height}H${x}Z`
}

function rectToD(element: Element, viewport: Partial<Size>): string | null {
  const x = coordinate(element, 'x', viewport.width)
  const y = coordinate(element, 'y', viewport.height)
  const width = coordinate(element, 'width', viewport.width)
  const height = coordinate(element, 'height', viewport.height)
  if (width <= 0 || height <= 0) return null
  // A radius left out, `auto`, or negative takes the other one's, before each fits its own side.
  const radius = (name: string, size: number | undefined): number | null => {
    const value = coordinate(element, name, size, -1)
    return value < 0 ? null : value
  }
  const ownX = radius('rx', viewport.width)
  const ownY = radius('ry', viewport.height)
  const rx = Math.min(ownX ?? ownY ?? 0, width / 2)
  const ry = Math.min(ownY ?? ownX ?? 0, height / 2)
  if (rx === 0 || ry === 0) return rectPath({ x, y, width, height })
  const right = x + width
  const bottom = y + height
  const corner = (endX: number, endY: number) => `A${rx},${ry},0,0,1,${endX},${endY}`
  return [
    `M${x + rx},${y}H${right - rx}${corner(right, y + ry)}`,
    `V${bottom - ry}${corner(right - rx, bottom)}`,
    `H${x + rx}${corner(x, bottom - ry)}`,
    `V${y + ry}${corner(x + rx, y)}Z`
  ].join('')
}

/** `points` as SVG reads it, up to its first error; null for fewer than two points. */
function pointsToD(element: Element, close: boolean): string | null {
  const path = svgpath(`M${element.getAttribute('points')?.trim() ?? ''}`)
  let count = 0
  path.iterate(() => {
    count++
  })
  if (count < 2) return null
  return `${path.toString()}${close ? 'Z' : ''}`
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
