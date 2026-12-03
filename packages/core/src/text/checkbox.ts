import type { VisualBounds } from '@open-pencil/scene-graph/geometry'
import { LIST_CHECKBOX_SIZE } from '@open-pencil/scene-graph/text'

import type { GlyphOutlineSource, OutlineCommand } from './font/glyphs'

// A checklist item's box, in em with y down from the baseline, its left edge at the pen. Its size,
// stroke, and corners follow the ▢ FigJam types for `[ ] ` in Inter, measured at 24 px: a square
// about as tall as a capital, standing on the baseline. A ticked box is filled, the tick cut out.

/** The box's side, and how far a checklist item's marker advances. */
export const CHECKBOX_SIZE = LIST_CHECKBOX_SIZE
const STROKE = 0.09
const RADIUS = 0.12

/** How far past a box's sides a pointer still hits it, as a share of its side. */
export const CHECKBOX_HIT_ROOM = 0.2

/** The glyph IDs the checkbox source answers to: an open box and a ticked one. */
export const CHECKBOX_GLYPH = { open: 1, checked: 2 } as const

type Point = readonly [number, number]

/** A rounded rectangle as quadratic corners, clockwise in y-down space or against it. */
function roundedRect(
  left: number,
  top: number,
  right: number,
  bottom: number,
  radius: number,
  clockwise: boolean
): OutlineCommand[] {
  const line = (x: number, y: number): OutlineCommand => ({ type: 'L', x, y })
  const corner = (x1: number, y1: number, x: number, y: number): OutlineCommand => ({
    type: 'Q',
    x1,
    y1,
    x,
    y
  })
  const sides = clockwise
    ? [
        line(right - radius, top),
        corner(right, top, right, top + radius),
        line(right, bottom - radius),
        corner(right, bottom, right - radius, bottom),
        line(left + radius, bottom),
        corner(left, bottom, left, bottom - radius),
        line(left, top + radius),
        corner(left, top, left + radius, top)
      ]
    : [
        corner(left, top, left, top + radius),
        line(left, bottom - radius),
        corner(left, bottom, left + radius, bottom),
        line(right - radius, bottom),
        corner(right, bottom, right, bottom - radius),
        line(right, top + radius),
        corner(right, top, right - radius, top),
        line(left + radius, top)
      ]
  return [{ type: 'M', x: left + radius, y: top }, ...sides, { type: 'Z' }]
}

/** The tick's centre line across the box, as fractions of its side from its top-left corner. */
const TICK: readonly Point[] = [
  [0.24, 0.52],
  [0.43, 0.71],
  [0.77, 0.31]
]
const TICK_WIDTH = 0.13

function unitNormal([ax, ay]: Point, [bx, by]: Point): Point {
  const length = Math.hypot(bx - ax, by - ay)
  return [-(by - ay) / length, (bx - ax) / length]
}

/** The tick as a closed outline `width` wide around its centre line, mitred at its bend. */
function tickOutline(points: readonly Point[], width: number): Point[] {
  const [a, b, c] = points
  const half = width / 2
  const first = unitNormal(a, b)
  const second = unitNormal(b, c)
  const bisector: Point = [first[0] + second[0], first[1] + second[1]]
  const length = Math.hypot(bisector[0], bisector[1])
  const cos = (bisector[0] * first[0] + bisector[1] * first[1]) / length
  const miter: Point = [
    (bisector[0] / length) * (half / cos),
    (bisector[1] / length) * (half / cos)
  ]
  const off = (point: Point, normal: Point, side: 1 | -1): Point => [
    point[0] + normal[0] * half * side,
    point[1] + normal[1] * half * side
  ]
  return [
    off(a, first, 1),
    [b[0] + miter[0], b[1] + miter[1]],
    off(c, second, 1),
    off(c, second, -1),
    [b[0] - miter[0], b[1] - miter[1]],
    off(a, first, -1)
  ]
}

/** Twice the signed area of a polygon, positive for clockwise in y-down space. */
function signedArea(points: readonly Point[]): number {
  let area = 0
  for (const [index, [x, y]] of points.entries()) {
    const [nextX, nextY] = points[(index + 1) % points.length]
    area += x * nextY - nextX * y
  }
  return area
}

/** The tick, wound against the box so it cuts out of the filled one. */
function tickCommands(): OutlineCommand[] {
  const top = -CHECKBOX_SIZE
  const corner = tickOutline(TICK, TICK_WIDTH).map(([x, y]): Point => [
    x * CHECKBOX_SIZE,
    top + y * CHECKBOX_SIZE
  ])
  const counterClockwise = signedArea(corner) > 0 ? corner.toReversed() : corner
  return [
    ...counterClockwise.map(([x, y], index): OutlineCommand => ({
      type: index === 0 ? 'M' : 'L',
      x,
      y
    })),
    { type: 'Z' }
  ]
}

const OPEN_BOX: readonly OutlineCommand[] = [
  ...roundedRect(0, -CHECKBOX_SIZE, CHECKBOX_SIZE, 0, RADIUS, true),
  ...roundedRect(
    STROKE,
    -CHECKBOX_SIZE + STROKE,
    CHECKBOX_SIZE - STROKE,
    -STROKE,
    RADIUS - STROKE,
    false
  )
]

const CHECKED_BOX: readonly OutlineCommand[] = [
  ...roundedRect(0, -CHECKBOX_SIZE, CHECKBOX_SIZE, 0, RADIUS, true),
  ...tickCommands()
]

/** The box of a checklist item at `size`, open or ticked, its left edge at the pen. */
export function checkboxOutline(size: number, checked: boolean): OutlineCommand[] {
  return (checked ? CHECKED_BOX : OPEN_BOX).map((command) => {
    const scaled: OutlineCommand = { type: command.type }
    for (const key of ['x', 'y', 'x1', 'y1', 'x2', 'y2'] as const) {
      const value = command[key]
      if (value !== undefined) scaled[key] = value * size
    }
    return scaled
  })
}

/** The box `checkboxOutline(size)` draws in, y down from the baseline. */
export function checkboxBounds(size: number): VisualBounds {
  return { minX: 0, minY: -CHECKBOX_SIZE * size, maxX: CHECKBOX_SIZE * size, maxY: 0 }
}

/**
 * The box as glyphs of no font, for everything that reads a text's glyphs: their outlines for
 * export and their extents for the text's ink. It shapes no characters of its own.
 */
export const CHECKBOX_SOURCE: GlyphOutlineSource = {
  covers: () => false,
  glyphOf: () => 0,
  shape: () => [],
  outline: (glyphId, fontSize) =>
    glyphId === CHECKBOX_GLYPH.open || glyphId === CHECKBOX_GLYPH.checked
      ? checkboxOutline(fontSize, glyphId === CHECKBOX_GLYPH.checked)
      : null,
  extents: (glyphId, fontSize) =>
    glyphId === CHECKBOX_GLYPH.open || glyphId === CHECKBOX_GLYPH.checked
      ? checkboxBounds(fontSize)
      : null,
  capHeight: () => CHECKBOX_SIZE
}
