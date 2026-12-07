import { describe, expect, test } from 'bun:test'

import {
  exportBounds,
  renderNodesToPixels,
  withHeadlessExport
} from '@open-pencil/core/io/formats/raster'
import { SceneGraph, type VectorNetwork } from '@open-pencil/scene-graph'
import { computeAccurateBounds } from '@open-pencil/scene-graph/geometry'

interface Extent {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

const zero = { x: 0, y: 0 }
const line = (start: number, end: number) => ({ start, end, tangentStart: zero, tangentEnd: zero })
const VECTOR_AT = 250
const CANVAS_SIZE = 600
const INK_ALPHA = 8
const ANTIALIAS_PIXEL = 1

const splitTriangle: VectorNetwork = {
  vertices: [
    { x: 0, y: 30 },
    { x: 100, y: 0 },
    { x: 100, y: 60 },
    { x: 100, y: 30 }
  ],
  segments: [line(0, 1), line(1, 3), line(3, 2), line(2, 0), line(0, 3)],
  regions: [
    { windingRule: 'NONZERO', loops: [[0, 1, 4]] },
    { windingRule: 'NONZERO', loops: [[4, 2, 3]] }
  ]
}

const triangleAroundASplitEdge: VectorNetwork = {
  ...splitTriangle,
  regions: [{ windingRule: 'NONZERO', loops: [[0, 1, 2, 3]] }]
}

const tipWithSpokeAndTail: VectorNetwork = {
  vertices: [
    { x: 5, y: 30 },
    { x: 105, y: 0 },
    { x: 105, y: 60 },
    { x: 105, y: 30 },
    { x: 0, y: 30 }
  ],
  segments: [line(0, 1), line(1, 2), line(2, 0), line(0, 3), line(0, 4)],
  regions: [{ windingRule: 'NONZERO', loops: [[0, 1, 2]] }]
}

const teardrop: VectorNetwork = {
  vertices: [{ x: 0, y: 50 }],
  segments: [{ start: 0, end: 0, tangentStart: { x: 100, y: -40 }, tangentEnd: { x: 100, y: 40 } }],
  regions: [{ windingRule: 'NONZERO', loops: [[0]] }]
}

const openY: VectorNetwork = {
  vertices: [
    { x: 40, y: 40 },
    { x: 240, y: 40 },
    { x: 40 + 200 * Math.cos(Math.PI / 6), y: 40 + 200 * Math.sin(Math.PI / 6) },
    { x: 0, y: 0 }
  ],
  segments: [line(0, 1), line(0, 2), line(0, 3)],
  regions: []
}

/** Where a vector's pixels land against the bounds its export takes, both on the page. */
async function drawnAgainstBounds(
  vectorNetwork: VectorNetwork,
  weight: number,
  align: 'OUTSIDE' | 'CENTER',
  filled: boolean
): Promise<{ ink: Extent; bounds: Extent }> {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const canvas = graph.createNode('FRAME', page, { width: CANVAS_SIZE, height: CANVAS_SIZE })
  const box = computeAccurateBounds(vectorNetwork)
  const vertices = vectorNetwork.vertices.map((vertex) => ({
    x: vertex.x - box.x,
    y: vertex.y - box.y
  }))
  const fill = {
    type: 'SOLID' as const,
    color: { r: 1, g: 0, b: 0, a: 1 },
    opacity: 1,
    visible: true
  }
  const vector = graph.createNode('VECTOR', canvas.id, {
    x: VECTOR_AT,
    y: VECTOR_AT,
    width: box.width,
    height: box.height,
    fills: filled ? [fill] : [],
    strokes: [
      {
        type: 'SOLID',
        color: { r: 0, g: 0, b: 0, a: 1 },
        weight,
        opacity: 1,
        visible: true,
        align,
        join: 'MITER'
      }
    ],
    strokeMiterLimit: 4,
    vectorNetwork: { ...vectorNetwork, vertices }
  })
  const bounds = exportBounds(graph, [vector.id])
  const origin = exportBounds(graph, [canvas.id])
  const pixels = await withHeadlessExport(async (renderer, ck) =>
    renderNodesToPixels(ck, renderer, graph, page, [canvas.id], { scale: 1 })
  )
  if (!bounds || !origin || !pixels) {
    throw new Error('Nothing drawn')
  }
  const ink = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  for (let y = 0; y < pixels.height; y++) {
    for (let x = 0; x < pixels.width; x++) {
      if (pixels.data[(y * pixels.width + x) * 4 + 3] > INK_ALPHA) {
        ink.minX = Math.min(ink.minX, origin.minX + x)
        ink.minY = Math.min(ink.minY, origin.minY + y)
        ink.maxX = Math.max(ink.maxX, origin.minX + x + 1)
        ink.maxY = Math.max(ink.maxY, origin.minY + y + 1)
      }
    }
  }
  return { ink, bounds }
}

function expectToCover(bounds: Extent, ink: Extent): void {
  expect(bounds.minX).toBeLessThanOrEqual(ink.minX + ANTIALIAS_PIXEL)
  expect(bounds.minY).toBeLessThanOrEqual(ink.minY + ANTIALIAS_PIXEL)
  expect(bounds.maxX).toBeGreaterThanOrEqual(ink.maxX - ANTIALIAS_PIXEL)
  expect(bounds.maxY).toBeGreaterThanOrEqual(ink.maxY - ANTIALIAS_PIXEL)
}

describe('render bounds of a vector that turns at a junction', () => {
  test.each([
    ['a region stroke joining the outline across the junction', splitTriangle],
    ['a single region whose loop turns where a split edge meets it', triangleAroundASplitEdge],
    ['a region loop turning past open segments between its ends', tipWithSpokeAndTail],
    ['a teardrop loop closing on its own vertex', teardrop]
  ])('hold the miter of %s', async (_, network) => {
    const { ink, bounds } = await drawnAgainstBounds(network, 20, 'OUTSIDE', true)
    expectToCover(bounds, ink)
  })

  test('add no miter where open lines meet, since their runs take caps there', async () => {
    const weight = 10
    const { ink, bounds } = await drawnAgainstBounds(openY, weight, 'CENTER', false)
    expectToCover(bounds, ink)
    const capReach = weight / 2 + ANTIALIAS_PIXEL
    expect(bounds.minX).toBeGreaterThanOrEqual(ink.minX - capReach)
    expect(bounds.minY).toBeGreaterThanOrEqual(ink.minY - capReach)
    expect(bounds.maxX).toBeLessThanOrEqual(ink.maxX + capReach)
    expect(bounds.maxY).toBeLessThanOrEqual(ink.maxY + capReach)
  })
})
