import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  getAxisAlignedWorldBounds,
  getWorldMatrix,
  placeInResizedBounds,
  placeRotatedAbout,
  selectionPlacement
} from '@open-pencil/scene-graph/coordinate'
import Matrix from '@open-pencil/scene-graph/matrix'
import type { Rect } from '@open-pencil/scene-graph/primitives'

function expectRect(actual: Rect, expected: Rect) {
  expect(actual.x).toBeCloseTo(expected.x, 6)
  expect(actual.y).toBeCloseTo(expected.y, 6)
  expect(actual.width).toBeCloseTo(expected.width, 6)
  expect(actual.height).toBeCloseTo(expected.height, 6)
}

describe('placing a layer in resized selection bounds', () => {
  test('scales an unrotated layer’s box with the bounds', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const node = graph.createNode('RECTANGLE', page.id, { x: 50, y: 20, width: 50, height: 30 })
    const placement = selectionPlacement(node, graph)

    const rect = placeInResizedBounds(
      placement,
      { x: 0, y: 0, width: 100, height: 100 },
      { x: 0, y: 0, width: 200, height: 50 }
    )
    expectRect(rect, { x: 100, y: 10, width: 100, height: 15 })
  })

  test('gives the box in the parent’s space', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const frame = graph.createNode('FRAME', page.id, { x: 100, y: 100, width: 300, height: 300 })
    const node = graph.createNode('RECTANGLE', frame.id, { x: 10, y: 10, width: 20, height: 20 })
    const placement = selectionPlacement(node, graph)

    // The selection's canvas bounds grow to the right and down from the layer's canvas corner.
    const rect = placeInResizedBounds(
      placement,
      { x: 110, y: 110, width: 20, height: 20 },
      { x: 110, y: 110, width: 40, height: 60 }
    )
    expectRect(rect, { x: 10, y: 10, width: 40, height: 60 })
  })

  test('a box back at its start leaves the layer exactly as it was', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const node = graph.createNode('RECTANGLE', page.id, { width: 100, height: 900, skew: 0.0005 })
    const box = { x: 0, y: 0, width: 100, height: 900 }
    expect(node).toMatchObject(placeInResizedBounds(selectionPlacement(node, graph), box, box))
  })

  test('leaves the edges of a skewed layer off whole pixels, where its sides would miss the box', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const node = graph.createNode('RECTANGLE', page.id, { width: 100, height: 100, skew: 60 })
    const placement = selectionPlacement(node, graph)
    const from = getAxisAlignedWorldBounds(node, graph)
    const to = { ...from, width: from.width * 1.5 }
    expect(placeInResizedBounds(placement, from, to, { wholeEdges: true })).toEqual(
      placeInResizedBounds(placement, from, to)
    )
  })

  test('scales a turned layer inside a skewed frame by the scale alone', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const frame = graph.createNode('FRAME', page.id, { width: 300, height: 300, skew: 30 })
    const node = graph.createNode('RECTANGLE', frame.id, {
      x: 80,
      y: 80,
      width: 100,
      height: 60,
      rotation: 30
    })
    const placement = selectionPlacement(node, graph)
    const from = { x: 0, y: 0, width: 100, height: 100 }

    expectRect(placeInResizedBounds(placement, from, from, { wholeEdges: true }), node)
    const larger = placeInResizedBounds(placement, from, { ...from, width: 110, height: 110 })
    expect(larger.width).toBeCloseTo(110)
    expect(larger.height).toBeCloseTo(66)
    expect(larger.rotation).toBeCloseTo(30)
    expect(larger.skew).toBeCloseTo(0)
  })

  test('scales a rotated layer along its own axes and keeps its angle', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    // 100×20 turned a quarter: drawn upright, 20 wide and 100 tall.
    const node = graph.createNode('RECTANGLE', page.id, {
      x: 0,
      y: 0,
      width: 100,
      height: 20,
      rotation: 90
    })
    const from = getAxisAlignedWorldBounds(node, graph)
    const to = { ...from, width: from.width * 2 }
    const rect = placeInResizedBounds(selectionPlacement(node, graph), from, to)

    // Doubling the canvas width widens the layer's own height axis, which now runs across.
    expect(rect.width).toBeCloseTo(100, 6)
    expect(rect.height).toBeCloseTo(40, 6)
    expect(rect.rotation).toBeCloseTo(90, 6)
    const moved = graph.createNode('RECTANGLE', page.id, rect)
    expectRect(getAxisAlignedWorldBounds(moved, graph), to)
  })

  test('under an uneven scale a turned layer takes the angle and size Figma reports', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    // 100×50 turned 30° counterclockwise on the canvas, as Figma's 30°, about (150, 150).
    const node = graph.createNode('RECTANGLE', page.id, {
      x: 100,
      y: 125,
      width: 100,
      height: 50,
      rotation: -30
    })
    const placement = selectionPlacement(node, graph)
    const from = getAxisAlignedWorldBounds(node, graph)
    const to = { ...from, width: from.width * 2 }
    const placed = placeInResizedBounds(placement, from, to)

    // Figma skews the layer and then reports rotation 16.1°, W 180.3, H 66.2: its x axis
    // stretched to (√3, −½) and its y axis to (1, √3⁄2), the top-left corner kept in place.
    expect(placed.rotation).toBeCloseTo((-Math.atan2(0.5, Math.sqrt(3)) * 180) / Math.PI, 6)
    expect(placed.width).toBeCloseTo(100 * Math.hypot(Math.sqrt(3), 0.5), 6)
    expect(placed.height).toBeCloseTo(50 * Math.hypot(1, Math.sqrt(3) / 2), 6)
    const moved = graph.createNode('RECTANGLE', page.id, placed)
    const scaledX = (x: number) => to.x + (x - from.x) * 2
    const [ox, oy, tx, ty] = Matrix.mapPoints(placement.world, [0, 0, 100, 0])
    const [mx, my, nx, ny] = Matrix.mapPoints(getWorldMatrix(moved, graph), [0, 0, placed.width, 0])
    expect(mx).toBeCloseTo(scaledX(ox), 6)
    expect(my).toBeCloseTo(oy, 6)
    expect(nx).toBeCloseTo(scaledX(tx), 6)
    expect(ny).toBeCloseTo(ty, 6)
  })

  test('an even scale keeps a turned layer’s angle and scales it whole', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const node = graph.createNode('RECTANGLE', page.id, {
      x: 100,
      y: 125,
      width: 100,
      height: 50,
      rotation: -30
    })
    const from = getAxisAlignedWorldBounds(node, graph)
    const to = { x: from.x, y: from.y, width: from.width * 2, height: from.height * 2 }
    const placed = placeInResizedBounds(selectionPlacement(node, graph), from, to)
    expect(placed.rotation).toBeCloseTo(-30, 6)
    expect(placed.width).toBeCloseTo(200, 6)
    expect(placed.height).toBeCloseTo(100, 6)
    expectRect(getAxisAlignedWorldBounds(graph.createNode('RECTANGLE', page.id, placed), graph), to)
  })
})

describe('placing a layer in a rotated selection', () => {
  test('swings the layer’s center about the pivot and turns it by the same angle', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const node = graph.createNode('RECTANGLE', page.id, { x: 100, y: 0, width: 40, height: 20 })
    const placed = placeRotatedAbout(selectionPlacement(node, graph), { x: 0, y: 0 }, 90)

    expect(placed.rotation).toBeCloseTo(90, 6)
    // The center (120, 10) turns a quarter about the origin to (−10, 120).
    const moved = graph.createNode('RECTANGLE', page.id, { ...placed, width: 40, height: 20 })
    const [cx, cy] = Matrix.mapPoints(getWorldMatrix(moved, graph), [20, 10])
    expect(cx).toBeCloseTo(-10, 6)
    expect(cy).toBeCloseTo(120, 6)
  })

  test('a mirrored layer’s rotation runs the other way to turn the same way on the canvas', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const node = graph.createNode('RECTANGLE', page.id, {
      x: 0,
      y: 0,
      width: 40,
      height: 20,
      flipX: true
    })
    const placed = placeRotatedAbout(selectionPlacement(node, graph), { x: 20, y: 10 }, 30)
    expect(placed.rotation).toBeCloseTo(-30, 6)
    expect(placed.x).toBeCloseTo(0, 6)
    expect(placed.y).toBeCloseTo(0, 6)
  })
})
