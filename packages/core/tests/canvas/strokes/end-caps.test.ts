import { afterAll, expect, test } from 'bun:test'

import { unpremultipliedPixels } from '#core-tests/helpers/figma-rows'

import { SceneGraph, type StrokeCap } from '@open-pencil/scene-graph'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { straightNetwork } from '@open-pencil/scene-graph/vector-network'
import { expectDefined } from '@open-pencil/test-support/assert'

import { SkiaRenderer } from '#core/canvas/renderer/skia'
import { getCanvasKit } from '#core/canvaskit'
import { renderNodesToImage } from '#core/io/formats/raster/render'
import { renderNodesToSVG } from '#core/io/formats/svg'

const ck = await getCanvasKit()
const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(1, 1), 'surface'))
afterAll(() => renderer.destroy())

const WEIGHT = 20
/** Room around the line on every side of the white frame it is drawn in. */
const ROOM = 20

interface Ends {
  /** Left out, the end takes the layer's cap. */
  start?: StrokeCap
  end?: StrokeCap
  /** The layer's own cap, which each end overrides. */
  cap?: StrokeCap
  opacity?: number
  dashPattern?: number[]
  /** Where the line ends; it starts at the origin. */
  to?: Vector
}

/** A frame holding a 100 px line of weight 20 whose ends take their own caps. */
function scene({
  start,
  end,
  cap = 'NONE',
  opacity = 1,
  dashPattern,
  to = { x: 100, y: 0 }
}: Ends) {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'page')
  const frame = graph.createNode('FRAME', page.id, {
    width: to.x + 2 * ROOM,
    height: to.y + 2 * ROOM,
    fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }]
  })
  const vectorNetwork = straightNetwork({ x: 0, y: 0 }, to)
  if (start) vectorNetwork.vertices[0].strokeCap = start
  if (end) vectorNetwork.vertices[1].strokeCap = end
  graph.createNode('VECTOR', frame.id, {
    x: ROOM,
    y: ROOM,
    width: to.x,
    height: to.y,
    vectorNetwork,
    strokeCap: cap,
    strokes: [
      {
        type: 'SOLID',
        color: { r: 0, g: 0, b: 0, a: 1 },
        weight: WEIGHT,
        opacity,
        visible: true,
        align: 'CENTER',
        dashPattern
      }
    ]
  })
  return { graph, page, frame }
}

/** Reads how dark the stroke is, from 0 to 255, at points measured from the line's start. */
function darkness(ends: Ends) {
  const { graph, page, frame } = scene(ends)
  const png = expectDefined(
    renderNodesToImage(ck, renderer, graph, page.id, [frame.id], { scale: 1, format: 'PNG' }),
    'png'
  )
  const image = expectDefined(ck.MakeImageFromEncoded(png), 'image')
  const width = image.width()
  const pixels = unpremultipliedPixels(ck, image)
  image.delete()
  // Heads reach past the frame, which the image then holds with room around it.
  const corner = pixels.findIndex((value, index) => index % 4 === 3 && value === 255) >> 2
  const [left, top] = [corner % width, Math.floor(corner / width)]
  return (x: number, y: number) => 255 - pixels[((y + top + ROOM) * width + x + left + ROOM) * 4]
}

// Figma's outlines for these lines reach from -10 to 110: a half circle at a round end, half a
// weight of square at a square one, and nothing past an end without a cap.
test('each end of a path draws its own round, square, or flat cap', () => {
  for (const cap of ['NONE', 'ROUND', 'SQUARE'] as const) {
    const roundSquare = darkness({ start: 'ROUND', end: 'SQUARE', cap })
    expect([roundSquare(-9, 0), roundSquare(-9, -9)]).toEqual([255, 0])
    expect([roundSquare(109, 0), roundSquare(109, -9), roundSquare(110, 0)]).toEqual([255, 255, 0])
    const flatRound = darkness({ start: 'NONE', end: 'ROUND', cap })
    expect([flatRound(-1, 0), flatRound(0, 0), flatRound(108, 0)]).toEqual([0, 255, 255])
  }
})

test('a translucent stroke is as dark at its caps as along its line', () => {
  const at = darkness({ start: 'ROUND', end: 'SQUARE', opacity: 0.5 })
  const middle = at(50, 0)
  expect(middle).toBeGreaterThan(120)
  for (const x of [-5, -1, 0, 1, 99, 100, 105]) expect(at(x, 0)).toBe(middle)
})

// Fitted to the 100 px line as Figma fits it, [20, 20] gives dashes 0–8⅓, 25–41⅔, 58⅓–75, and 91⅔–100.
test('a dashed path caps its own ends, not the ends of its dashes', () => {
  const at = darkness({ start: 'ROUND', end: 'NONE', dashPattern: [20, 20] })
  expect([at(-8, 0), at(7, 0), at(10, 0), at(30, 0), at(43, 0)]).toEqual([255, 255, 0, 255, 0])
  for (const cap of ['NONE', 'ROUND'] as const) {
    const both = darkness({ start: 'ROUND', end: 'ROUND', cap, dashPattern: [20, 20] })
    expect([both(-8, 0), both(7, 0), both(10, 0), both(30, 0), both(43, 0)]).toEqual([
      255, 255, 0, 255, 0
    ])
    expect(both(107, 0)).toBe(255)
  }
})

test("a dashed path without caps of its own puts the layer's cap on every dash", () => {
  // Fitted, [20, 40] gives dashes 0–8⅓, 41⅔–58⅓, and 91⅔–100, each rounded 10 px past its ends.
  const at = darkness({ cap: 'ROUND', dashPattern: [20, 40] })
  expect([at(-8, 0), at(5, 0), at(16, 0), at(25, 0), at(35, 0)]).toEqual([255, 255, 255, 0, 255])
})

// On a diagonal, the cap's edge runs through the pixels at the line's start.
test('a translucent dashed path shows no seam between its own cap and its first dash', () => {
  const to = { x: 100, y: 100 }
  const at = darkness({ start: 'SQUARE', opacity: 0.5, dashPattern: [40, 20], to })
  const dash = at(10, 10)
  expect(dash).toBeGreaterThan(120)
  // The pixels the cap's edge, x + y = 0, runs through the middle of.
  for (const [x, y] of [
    [-1, 0],
    [0, -1],
    [-3, 2],
    [2, -3]
  ])
    expect(at(x, y)).toBe(dash)
})

test('a translucent head is as dark where the line runs into it as beside the line', () => {
  const at = darkness({ end: 'CIRCLE_FILLED', opacity: 0.5 })
  expect(at(70, 0)).toBeGreaterThan(120)
  expect(at(70, 0)).toBe(at(70, 15))
})

test('an exported diagonal path keeps the corners of its square caps', () => {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'page')
  const vectorNetwork = straightNetwork({ x: 0, y: 0 }, { x: 100, y: 100 })
  vectorNetwork.vertices[1].strokeCap = 'SQUARE'
  const path = graph.createNode('VECTOR', page.id, {
    width: 100,
    height: 100,
    vectorNetwork,
    strokes: [
      {
        type: 'SOLID',
        color: { r: 0, g: 0, b: 0, a: 1 },
        weight: WEIGHT,
        opacity: 1,
        visible: true,
        align: 'CENTER'
      }
    ]
  })
  const png = expectDefined(
    renderNodesToImage(ck, renderer, graph, page.id, [path.id], { scale: 1, format: 'PNG' }),
    'png'
  )
  const image = expectDefined(ck.MakeImageFromEncoded(png), 'image')
  const [width, height] = [image.width(), image.height()]
  const pixels = unpremultipliedPixels(ck, image)
  image.delete()
  const rightEdge = Array.from(
    { length: height },
    (_, y) => pixels[(y * width + width - 1) * 4 + 3]
  )
  expect(rightEdge.filter((alpha) => alpha > 127)).toEqual([])
})

test('SVG export stops the line flat and adds each end its cap', () => {
  const svgOf = (ends: Ends) => {
    const { graph, page, frame } = scene(ends)
    return expectDefined(renderNodesToSVG(graph, page.id, [frame.id], { xmlDeclaration: false }))
  }
  const mixed = svgOf({ start: 'ROUND', end: 'SQUARE', cap: 'ROUND' })
  expect(mixed).not.toContain('stroke-linecap')
  // Each cap reaches back over the line's end, a whole circle or square, so no seam shows there.
  expect(mixed).toContain('M0 10A10 10 0 0 1 0 -10A10 10 0 0 1 0 10Z')
  expect(mixed).toContain('M90 -10L110 -10L110 10L90 10Z')
  const translucent = svgOf({ start: 'ROUND', end: 'CIRCLE_FILLED', opacity: 0.5 })
  expect(translucent).toContain('<g opacity="0.5">')
  expect(translucent).not.toContain('stroke-opacity')
  expect(translucent).not.toContain('fill-opacity')
  const same = svgOf({ start: 'ROUND', end: 'ROUND', cap: 'ROUND' })
  expect(same).toContain('stroke-linecap="round"')
  expect(same).not.toContain('A10 10')
})

test('SVG export keeps caps off a gradient line, which can be translucent where they overlap', () => {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'page')
  const vectorNetwork = straightNetwork({ x: 0, y: 0 }, { x: 100, y: 0 })
  vectorNetwork.vertices[0].strokeCap = 'ROUND'
  const path = graph.createNode('VECTOR', page.id, {
    width: 100,
    height: 0,
    vectorNetwork,
    strokes: [
      {
        type: 'GRADIENT_LINEAR',
        color: { r: 0, g: 0, b: 0, a: 1 },
        weight: WEIGHT,
        opacity: 1,
        visible: true,
        align: 'CENTER',
        gradientStops: [
          { position: 0, color: { r: 0, g: 0, b: 0, a: 0.5 } },
          { position: 1, color: { r: 0, g: 0, b: 0, a: 1 } }
        ],
        gradientTransform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
      }
    ]
  })
  const svg = expectDefined(renderNodesToSVG(graph, page.id, [path.id], { xmlDeclaration: false }))
  // A half circle past the line's start, not a whole one reaching back over it.
  expect(svg).toContain('M0 10A10 10 0 0 1 0 -10Z')
  expect(svg).not.toContain('A10 10 0 0 1 0 10Z')
})
