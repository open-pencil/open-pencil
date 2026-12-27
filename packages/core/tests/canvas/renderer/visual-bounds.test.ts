import { describe, expect, spyOn, test } from 'bun:test'

import { computeContentBounds } from '@open-pencil/core/io/formats/raster'
import {
  SceneGraph,
  type Effect,
  type NodeType,
  type SceneNode,
  type Stroke
} from '@open-pencil/scene-graph'
import { blurReach, shadowReach } from '@open-pencil/scene-graph/blur'
import { getWorldMatrix } from '@open-pencil/scene-graph/coordinate'
import Matrix from '@open-pencil/scene-graph/matrix'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { pixelLength } from '@open-pencil/scene-graph/text'
import { maxOf, minOf } from '@open-pencil/std/arrays'
import { expectDefined } from '@open-pencil/test-support/assert'

import { RenderedBoundsCache } from '#core/canvas/renderer/visual-bounds'

function close(
  actual: unknown,
  expected: { minX: number; minY: number; maxX: number; maxY: number }
) {
  expect(actual).toEqual({
    minX: expect.closeTo(expected.minX, 6),
    minY: expect.closeTo(expected.minY, 6),
    maxX: expect.closeTo(expected.maxX, 6),
    maxY: expect.closeTo(expected.maxY, 6)
  })
}

function emptyPage() {
  const graph = new SceneGraph()
  return { graph, pageId: expectDefined(graph.getPages()[0]).id }
}

function boundsOf(props: Partial<SceneNode>, type: NodeType = 'RECTANGLE') {
  const { graph, pageId } = emptyPage()
  const node = graph.createNode(type, pageId, { x: 100, y: 200, width: 50, height: 60, ...props })
  return expectDefined(computeContentBounds(graph, [node.id]))
}

function stroke(weight: number, align: Stroke['align'], visible = true): Stroke {
  return { type: 'SOLID', weight, visible, align, color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1 }
}

function shadow(radius: number, offset: Vector, visible = true, spread = 0): Effect {
  return {
    type: 'DROP_SHADOW',
    visible,
    radius,
    spread,
    offset,
    color: { r: 0, g: 0, b: 0, a: 0.5 }
  }
}

function commandsBlobFromPoints(points: Vector[]): Uint8Array {
  const blob = new Uint8Array(points.length * 9 + 1)
  const view = new DataView(blob.buffer)
  let offset = 0
  for (const point of points) {
    blob[offset] = 1
    view.setFloat32(offset + 1, point.x, true)
    view.setFloat32(offset + 5, point.y, true)
    offset += 9
  }
  blob[offset] = 0
  return blob
}

const plain = { minX: 100, minY: 200, maxX: 150, maxY: 260 }

describe('content bounds', () => {
  test('hold a turned frame where it draws, turned about its centre', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const frame = graph.createNode('FRAME', page.id, {
      x: 250,
      y: 250,
      width: 300,
      height: 180,
      rotation: 90
    })

    close(computeContentBounds(graph, [frame.id]), { minX: 310, minY: 190, maxX: 490, maxY: 490 })
  })

  test('hold a child of a turned parent where the parent puts it', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const parent = graph.createNode('FRAME', page.id, {
      x: 100,
      y: 100,
      width: 100,
      height: 100,
      rotation: 90,
      clipsContent: false
    })
    const child = graph.createNode('RECTANGLE', parent.id, { x: 120, y: 0, width: 40, height: 10 })
    const corners = Matrix.mapPoints(getWorldMatrix(child, graph), [0, 0, 40, 0, 40, 10, 0, 10])
    const xs = corners.filter((_, index) => index % 2 === 0)
    const ys = corners.filter((_, index) => index % 2 === 1)

    close(computeContentBounds(graph, [child.id]), {
      minX: minOf(xs),
      minY: minOf(ys),
      maxX: maxOf(xs),
      maxY: maxOf(ys)
    })
    const both = computeContentBounds(graph, [parent.id])
    expect(both?.minX).toBeCloseTo(minOf([100, ...xs]), 6)
    expect(both?.maxY).toBeCloseTo(maxOf([200, ...ys]), 6)
  })

  test('leave out hidden layers', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const shown = graph.createNode('RECTANGLE', page.id, { width: 10, height: 10 })
    const hidden = graph.createNode('RECTANGLE', page.id, {
      x: 50,
      width: 10,
      height: 10,
      visible: false
    })

    expect(computeContentBounds(graph, [hidden.id])).toBeNull()
    close(computeContentBounds(graph, [shown.id, hidden.id]), {
      minX: 0,
      minY: 0,
      maxX: 10,
      maxY: 10
    })
  })

  test('leave out hidden children of visible layers', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const frame = graph.createNode('FRAME', page.id, {
      width: 100,
      height: 100,
      clipsContent: false
    })
    graph.createNode('RECTANGLE', frame.id, { x: 120, width: 40, height: 10, visible: false })

    close(computeContentBounds(graph, [frame.id]), { minX: 0, minY: 0, maxX: 100, maxY: 100 })
  })

  test('leave out a page-level layer placed at NaN', () => {
    const { graph, pageId } = emptyPage()
    const kept = graph.createNode('RECTANGLE', pageId, { x: 100, y: 200, width: 50, height: 60 })
    const broken = graph.createNode('RECTANGLE', pageId, { x: 0, y: 0, width: 10, height: 10 })
    graph.updateNode(broken.id, { x: Number.NaN })

    expect(computeContentBounds(graph, [kept.id, broken.id])).toEqual(plain)
    expect(computeContentBounds(graph, [broken.id])).toBeNull()
  })

  test('keep the children of a container whose own size is NaN', () => {
    const { graph, pageId } = emptyPage()
    const frame = graph.createNode('FRAME', pageId, {
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      clipsContent: false
    })
    graph.createNode('RECTANGLE', frame.id, { x: 100, y: 200, width: 50, height: 60 })
    graph.updateNode(frame.id, { width: Number.NaN })

    expect(computeContentBounds(graph, [frame.id])).toEqual(plain)
  })

  test('nothing visible has no bounds', () => {
    const { graph } = emptyPage()
    expect(computeContentBounds(graph, [])).toBeNull()
    expect(computeContentBounds(graph, ['missing'])).toBeNull()
  })

  test('a single axis-aligned node is its box', () => {
    expect(boundsOf({})).toEqual(plain)
  })

  test('several nodes give their union', () => {
    const { graph, pageId } = emptyPage()
    const a = graph.createNode('RECTANGLE', pageId, { x: 100, y: 200, width: 50, height: 60 })
    const b = graph.createNode('RECTANGLE', pageId, { x: 300, y: 400, width: 30, height: 30 })
    expect(computeContentBounds(graph, [a.id, b.id])).toEqual({
      minX: 100,
      minY: 200,
      maxX: 330,
      maxY: 430
    })
  })

  test('a rotated node grows its box', () => {
    const rotated = boundsOf({ width: 100, height: 50, rotation: 45 })
    expect(rotated.maxX - rotated.minX).toBeGreaterThan(100)
    expect(rotated.maxY - rotated.minY).toBeGreaterThan(50)
  })

  test('an OUTSIDE stroke grows each side by its weight', () => {
    expect(boundsOf({ strokes: [stroke(10, 'OUTSIDE')] })).toEqual({
      minX: 90,
      minY: 190,
      maxX: 160,
      maxY: 270
    })
  })

  test('a CENTER stroke grows each side by half its weight', () => {
    expect(boundsOf({ strokes: [stroke(10, 'CENTER')] })).toEqual({
      minX: 95,
      minY: 195,
      maxX: 155,
      maxY: 265
    })
  })

  test('INSIDE and invisible strokes leave the box as it is', () => {
    expect(boundsOf({ strokes: [stroke(10, 'INSIDE')] })).toEqual(plain)
    expect(boundsOf({ strokes: [stroke(100, 'OUTSIDE', false)] })).toEqual(plain)
  })

  test('several strokes take the largest overflow', () => {
    const strokes = [stroke(2, 'OUTSIDE'), stroke(8, 'CENTER'), stroke(4, 'INSIDE')]
    expect(boundsOf({ strokes })).toEqual({ minX: 96, minY: 196, maxX: 154, maxY: 264 })
  })

  test('a drop shadow is the box moved by its offset, grown to where its ink fades', () => {
    const reach = shadowReach(10, 0.5)
    expect(boundsOf({ effects: [shadow(10, { x: 5, y: -3 })] })).toEqual({
      minX: 105 - reach,
      minY: 197 - reach,
      maxX: 155 + reach,
      maxY: 257 + reach
    })
  })

  test('a layer blur grows every side to where its kernel ends', () => {
    const blur: Effect = { ...shadow(20, { x: 0, y: 0 }), type: 'LAYER_BLUR' }
    const reach = blurReach(20)
    expect(boundsOf({ effects: [blur] })).toEqual({
      minX: 100 - reach,
      minY: 200 - reach,
      maxX: 150 + reach,
      maxY: 260 + reach
    })
  })

  test('an invisible effect leaves the box as it is', () => {
    expect(boundsOf({ effects: [shadow(100, { x: 200, y: 200 }, false, 50)] })).toEqual(plain)
  })

  test('a stroke and a shadow add up', () => {
    const bounds = boundsOf({
      strokes: [stroke(5, 'OUTSIDE')],
      effects: [shadow(10, { x: 3, y: 3 })]
    })
    const reach = shadowReach(10, 0.5)
    expect(bounds).toEqual({
      minX: 98 - reach,
      minY: 198 - reach,
      maxX: 158 + reach,
      maxY: 268 + reach
    })
  })

  test('several shadows each reach as far as their own offset and blur take them', () => {
    const effects = [shadow(5, { x: 10, y: 0 }), shadow(3, { x: -10, y: 0 })]
    expect(boundsOf({ effects })).toEqual({
      minX: 90 - shadowReach(3, 0.5),
      minY: 200 - shadowReach(5, 0.5),
      maxX: 160 + shadowReach(5, 0.5),
      maxY: 260 + shadowReach(5, 0.5)
    })
  })

  test('inside stroke geometry does not grow the box, outside stroke geometry does', () => {
    const strokeGeometry = [
      {
        commandsBlob: commandsBlobFromPoints([
          { x: -3, y: -3 },
          { x: 103, y: 53 }
        ]),
        windingRule: 'NONZERO' as const
      }
    ]
    const at = { x: 10, y: 20, width: 100, height: 50, strokeGeometry }
    expect(boundsOf({ ...at, strokes: [stroke(1, 'INSIDE')] }, 'COMPONENT')).toEqual({
      minX: 10,
      minY: 20,
      maxX: 110,
      maxY: 70
    })
    expect(boundsOf({ ...at, strokes: [stroke(1, 'OUTSIDE')] }, 'FRAME')).toEqual({
      minX: 7,
      minY: 17,
      maxX: 113,
      maxY: 73
    })
  })

  test('a descendant line reaches as far as its arrow head', () => {
    const { graph, pageId } = emptyPage()
    const frame = graph.createNode('FRAME', pageId, { width: 100, height: 50, fills: [] })
    graph.createNode('LINE', frame.id, {
      width: 100,
      height: 0,
      strokeCap: 'ARROW_EQUILATERAL',
      strokes: [stroke(4, 'CENTER')]
    })
    const bounds = expectDefined(computeContentBounds(graph, [frame.id]))
    // A triangle head reaches furthest on a short line: from the end to its base corners. A
    // line's head sits on its stroke's middle, half a weight off the line.
    expect(bounds.minY).toBeCloseTo(-4 * Math.hypot(5, 5 / Math.sqrt(3)) - 2, 5)
  })

  test('a clipping frame keeps descendants past its edge out', () => {
    const { graph, pageId } = emptyPage()
    const root = graph.createNode('FRAME', pageId, { width: 100, height: 100, clipsContent: true })
    const row = graph.createNode('FRAME', root.id, {
      y: 120,
      width: 100,
      height: 50,
      clipsContent: true
    })
    graph.createNode('FRAME', row.id, { width: 50, height: 50 })
    expect(computeContentBounds(graph, [root.id])).toEqual({
      minX: 0,
      minY: 0,
      maxX: 100,
      maxY: 100
    })
  })

  test('a clipping ancestor outside the export does not clip it', () => {
    const { graph, pageId } = emptyPage()
    const clip = graph.createNode('FRAME', pageId, { width: 100, height: 100, clipsContent: true })
    const child = graph.createNode('RECTANGLE', clip.id, { x: 80, width: 50, height: 20 })
    expect(computeContentBounds(graph, [child.id])).toEqual({
      minX: 80,
      minY: 0,
      maxX: 130,
      maxY: 20
    })
  })
})

describe('text past its box', () => {
  function textBounds(props: Partial<SceneNode>) {
    return boundsOf({ x: 10, y: 20, width: 110, height: 40, ...props }, 'TEXT')
  }

  // Figma 126 draws a fixed-size text's lines past its box.
  test('lines past a fixed-size box reach the visual bounds', () => {
    expect(textBounds({ derivedTextHeight: 154 })).toEqual({
      minX: 10,
      minY: 20,
      maxX: 120,
      maxY: 174
    })
  })

  test('lines past the box turn with the text', () => {
    const bounds = textBounds({ derivedTextHeight: 154, rotation: 90 })
    expect(bounds.maxX - bounds.minX).toBeCloseTo(154)
    expect(bounds.maxY - bounds.minY).toBeCloseTo(110)
  })

  // Figma 126 lets a 20 px line in a 12 px box run past the side away from its vertical alignment.
  test('lines past a fixed-size box reach away from its vertical alignment', () => {
    const rows = (textAlignVertical: SceneNode['textAlignVertical']) => {
      const bounds = textBounds({ y: 0, height: 12, derivedTextHeight: 20, textAlignVertical })
      return [bounds.minY, bounds.maxY]
    }
    expect(rows('TOP')).toEqual([0, 20])
    expect(rows('CENTER')).toEqual([-4, 16])
    expect(rows('BOTTOM')).toEqual([-8, 12])
  })

  test('lines within the box leave it as it is', () => {
    expect(textBounds({ derivedTextHeight: 30 }).maxY).toBe(60)
  })

  test('an underline reaches below the box', () => {
    const normal = textBounds({ height: 23, fontSize: 32 })
    const decorated = textBounds({
      height: 23,
      fontSize: 32,
      textDecoration: 'UNDERLINE',
      textUnderlineOffset: pixelLength(5),
      textDecorationThickness: pixelLength(2)
    })
    expect(normal.maxY).toBe(43)
    expect(decorated.maxY).toBeCloseTo(61.2, 6)
  })
})

describe('RenderedBoundsCache', () => {
  function frameWithTwoChildren() {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const frame = graph.createNode('FRAME', page, { width: 10, height: 10, clipsContent: false })
    const first = graph.createNode('RECTANGLE', frame.id, { width: 10, height: 10 })
    const second = graph.createNode('RECTANGLE', frame.id, { y: 20, width: 10, height: 10 })
    return { graph, frame, first, second }
  }

  test('measures a node the graph does not hold apart from the layer whose id it takes', () => {
    const { graph, first } = frameWithTwoChildren()
    const cache = new RenderedBoundsCache()
    expect(cache.ownAxes(graph, first).maxX).toBe(10)
    const drawnInItsPlace = { ...first, width: 100 }
    expect(cache.ownAxes(graph, drawnInItsPlace).maxX).toBe(100)
    expect(cache.ownAxes(graph, first).maxX).toBe(10)
  })

  test('measures a previewed node and its ancestors again, and keeps the rest', () => {
    const { graph, frame, first, second } = frameWithTwoChildren()
    const cache = new RenderedBoundsCache()
    expect(cache.ownAxes(graph, frame).maxX).toBe(10)
    expect(cache.ownAxes(graph, second).maxX).toBe(10)
    second.width = 50
    graph.updateNodePreview(first.id, { width: 100 })
    expect(cache.ownAxes(graph, first).maxX).toBe(100)
    expect(cache.ownAxes(graph, second).maxX).toBe(10)
    expect(cache.ownAxes(graph, frame).maxX).toBe(100)
  })

  test('forgets a redrawn node and its ancestors, and keeps the rest', () => {
    const { graph, frame, first, second } = frameWithTwoChildren()
    const cache = new RenderedBoundsCache()
    expect(cache.ownAxes(graph, frame).maxX).toBe(10)
    expect(cache.ownAxes(graph, second).maxX).toBe(10)
    first.width = 100
    second.width = 50
    cache.forget(first.id)
    expect(cache.ownAxes(graph, first).maxX).toBe(100)
    expect(cache.ownAxes(graph, second).maxX).toBe(10)
    expect(cache.ownAxes(graph, frame).maxX).toBe(100)
  })
})

describe('content bounds asked for after each edit', () => {
  test('hold what the layers draw now, and read only what was edited', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const still = graph.createNode('FRAME', page, {
      width: 100,
      height: 100,
      clipsContent: false
    })
    const stillChild = graph.createNode('RECTANGLE', still.id, { x: 80, width: 60, height: 10 })
    const edited = graph.createNode('FRAME', page, {
      x: 300,
      width: 100,
      height: 100,
      clipsContent: false
    })
    const child = graph.createNode('RECTANGLE', edited.id, { width: 50, height: 50 })
    const turned = graph.createNode('RECTANGLE', page, {
      y: 400,
      width: 90,
      height: 30,
      rotation: 30
    })
    const ids = [still.id, edited.id, turned.id]
    const cache = new RenderedBoundsCache()
    expect(cache.contentBounds(graph, ids)).toEqual(computeContentBounds(graph, ids))

    graph.updateNode(child.id, { x: 500 })
    const read = spyOn(graph, 'getNode')
    const bounds = cache.contentBounds(graph, ids)
    const readIds = read.mock.calls.map(([id]) => id)
    read.mockRestore()

    expect(bounds).toEqual(computeContentBounds(graph, ids))
    expect(bounds?.maxX).toBe(850)
    expect(readIds).toContain(child.id)
    expect(readIds).not.toContain(stillChild.id)
    cache.dispose()
  })
})
