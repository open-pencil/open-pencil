import { afterAll, expect, test } from 'bun:test'

import { SceneGraph, type StrokeCap, type VectorNetwork } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'

import { SkiaRenderer } from '#core/canvas/renderer/skia'
import { getCanvasKit } from '#core/canvaskit'
import { renderNodesToImage } from '#core/io/formats/raster/render'

const ck = await getCanvasKit()
const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(1, 1), 'surface'))
afterAll(() => renderer.destroy())

const OUTER = 60
const INNER = { from: 20, to: 40 }
const WEIGHT = 2
const corner = { x: 0, y: 0 }

/** A closed loop through `points`, its vertices numbered from `first`. */
function loop(points: Vector[], first: number) {
  return points.map((_, i) => ({
    start: first + i,
    end: first + ((i + 1) % points.length),
    tangentStart: corner,
    tangentEnd: corner
  }))
}

/** The points along a square's sides, `steps` segments to a side. */
function square(from: number, to: number, steps: number): Vector[] {
  const side = (to - from) / steps
  const along = (i: number) => from + i * side
  return [
    ...Array.from({ length: steps }, (_, i) => ({ x: along(i), y: from })),
    ...Array.from({ length: steps }, (_, i) => ({ x: to, y: along(i) })),
    ...Array.from({ length: steps }, (_, i) => ({ x: to - i * side, y: to })),
    ...Array.from({ length: steps }, (_, i) => ({ x: from, y: to - i * side }))
  ]
}

// A frame-like ring: an outer square of four segments around an inner one whose sides are each
// four 5 px segments, shorter than one dash.
const outer = square(0, OUTER, 1)
const inner = square(INNER.from, INNER.to, 4)
const RING: VectorNetwork = {
  vertices: [...outer, ...inner],
  segments: [...loop(outer, 0), ...loop(inner, outer.length)],
  regions: [
    {
      windingRule: 'EVENODD',
      loops: [outer.map((_, i) => i), inner.map((_, i) => outer.length + i)]
    }
  ]
}

/** Alpha along the row through `y`, from `x0` to `x1`, of the ring's dashed stroke. */
function strokeRow(y: number, x0: number, x1: number, dashPattern = [8, 8]): number[] {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'page')
  const ring = graph.createNode('VECTOR', page.id, {
    width: OUTER,
    height: OUTER,
    vectorNetwork: RING,
    fills: [],
    strokes: [
      {
        type: 'SOLID',
        color: { r: 0, g: 0, b: 0, a: 1 },
        weight: WEIGHT,
        opacity: 1,
        visible: true,
        align: 'CENTER',
        cap: 'NONE',
        join: 'MITER',
        dashPattern
      }
    ]
  })
  const png = expectDefined(
    renderNodesToImage(ck, renderer, graph, page.id, [ring.id], { scale: 1, format: 'PNG' }),
    'png'
  )
  const image = expectDefined(ck.MakeImageFromEncoded(png), 'image')
  try {
    // The export starts where the centred stroke's ink reaches, half its weight outside the ring.
    const offset = WEIGHT / 2
    const pixels = expectDefined(
      image.readPixels(x0 + offset, y + offset - 1, {
        alphaType: ck.AlphaType.Unpremul,
        colorType: ck.ColorType.RGBA_8888,
        colorSpace: ck.ColorSpace.SRGB,
        width: x1 - x0,
        height: 1
      }),
      'pixels'
    )
    return Array.from({ length: x1 - x0 }, (_, i) => pixels[i * 4 + 3])
  } finally {
    image.delete()
  }
}

const gaps = (row: number[]) => row.filter((alpha) => alpha === 0).length

test('a dashed vector dashes its first contour', () => {
  expect(gaps(strokeRow(0, 2, OUTER - 2))).toBeGreaterThan(10)
})

test('a dashed vector dashes every contour after the first, across its short segments', () => {
  // Figma fits the dash pattern to each segment, with half a dash at either end; restarting the
  // whole pattern on every 5 px segment inked the inner square solid.
  expect(gaps(strokeRow(INNER.from, INNER.from + 1, INNER.to - 1))).toBeGreaterThan(4)
})

test('a vector with dashes of no length or a negative one strokes solid', () => {
  for (const dashPattern of [[0], [0, 0], [8, -4], [1e-50, 1e-50], [3e38]]) {
    expect(gaps(strokeRow(0, 2, OUTER - 2, dashPattern))).toBe(0)
  }
})

test('a dash pattern too fine to fit joins a loop where it starts, as a solid stroke does', () => {
  // The outer square starts at its top left corner, whose miter reaches the export's first pixel.
  const [solid] = strokeRow(0, -1, 0, [])
  const [fine] = strokeRow(0, -1, 0, [0.0001, 0.0001])
  expect(solid).toBeGreaterThan(50)
  expect(fine).toBe(solid)
})

/** Alpha at points of a dashed open path, its stroke 4 px wide. */
function openPathAlpha(
  points: Vector[],
  dashPattern: number[],
  at: Vector[],
  cap: StrokeCap = 'NONE'
): number[] {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'page')
  const segments = points.slice(1).map((_, i) => ({
    start: i,
    end: i + 1,
    tangentStart: corner,
    tangentEnd: corner
  }))
  const path = graph.createNode('VECTOR', page.id, {
    width: points.reduce((most, p) => Math.max(most, p.x), 0),
    height: points.reduce((most, p) => Math.max(most, p.y), 0),
    vectorNetwork: { vertices: points, segments, regions: [] },
    strokes: [
      {
        type: 'SOLID',
        color: { r: 0, g: 0, b: 0, a: 1 },
        weight: 4,
        opacity: 1,
        visible: true,
        align: 'CENTER',
        cap,
        join: 'MITER',
        dashPattern
      }
    ]
  })
  const png = expectDefined(
    renderNodesToImage(ck, renderer, graph, page.id, [path.id], { scale: 1, format: 'PNG' }),
    'png'
  )
  const image = expectDefined(ck.MakeImageFromEncoded(png), 'image')
  try {
    // The export starts half the stroke's weight before the path.
    return at.map(({ x, y }) => {
      const pixel = expectDefined(
        image.readPixels(x + 2, y + 2, {
          alphaType: ck.AlphaType.Unpremul,
          colorType: ck.ColorType.RGBA_8888,
          colorSpace: ck.ColorSpace.SRGB,
          width: 1,
          height: 1
        }),
        'pixel'
      )
      return pixel[3]
    })
  } finally {
    image.delete()
  }
}

// Figma's stroke geometry for this path: [18, 12] fitted to the 100 px side gives dashes 0–10,
// 23⅓–43⅓, 56⅔–76⅔, and 90–100, to the 70 px one 0–10.5, 24.5–45.5, and 59.5–70, and the two
// dashes meeting at the corner join there.
test('a dashed path fits its pattern to each segment, as Figma does', () => {
  const points = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 70 }
  ]
  const along = [5, 16, 30, 50, 66, 83, 95].map((x) => ({ x, y: 0 }))
  const down = [5, 17, 35, 52, 65].map((y) => ({ x: 100, y }))
  expect(openPathAlpha(points, [18, 12], [...along, ...down, { x: 101, y: -1 }])).toEqual([
    255, 0, 255, 0, 255, 0, 255, 255, 0, 255, 0, 255, 255
  ])
})

// Figma drops a length of zero: [0, 10] dashes as [10], from 0 to 5, 15 to 25, and on. The odd
// cycle [5, 3, 7] is fitted once, seven times along 100 px: dashes 0–2.38, 5.24–11.9, 16.67–19.52.
test('a dashed path drops lengths of zero and fits an odd cycle once, as Figma does', () => {
  const line = [
    { x: 0, y: 0 },
    { x: 100, y: 0 }
  ]
  const at = (...xs: number[]) => xs.map((x) => ({ x, y: 0 }))
  const on = (alpha: number) => alpha > 200
  expect(openPathAlpha(line, [0, 10], at(2, 10, 20, 30)).map(on)).toEqual([
    true,
    false,
    true,
    false
  ])
  expect(openPathAlpha(line, [5, 0, 3, 7], at(1, 3, 8, 13, 17)).map(on)).toEqual([
    true,
    false,
    true,
    false,
    true
  ])
})

test('a dashed path however short still draws its round caps, as Figma does', () => {
  const tiny = [
    { x: 0, y: 0 },
    { x: 0.0005, y: 0 }
  ]
  const [alpha] = openPathAlpha(tiny, [20, 20], [{ x: 0, y: 0 }], 'ROUND')
  expect(alpha).toBeGreaterThan(200)
})
