import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { measuredVectorSubtraction } from '#core-tests/helpers/vector-boolean'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { FigmaAPI, type FigmaNodeProxy } from '@open-pencil/core/figma-api'
import { SceneGraph } from '@open-pencil/scene-graph'
import type { ConstraintType } from '@open-pencil/scene-graph'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'

import { booleanResultBounds } from '#core/canvas/boolean'

// The boxes at 260x190 were recorded in Figma desktop 126 with the same layers: a 200x150 frame
// holding a 40x35 rectangle at 20,20 and a 30x30 ellipse at 45,40.

type Operation = 'union' | 'subtract' | 'intersect' | 'exclude'
type Constraints = [ConstraintType, ConstraintType]

let renderer: SkiaRenderer

beforeAll(async () => {
  const ck = await getCanvasKit()
  const surface = ck.MakeSurface(64, 64)
  if (!surface) throw new Error('Could not create CanvasKit surface')
  renderer = new SkiaRenderer(ck, surface)
})

afterAll(() => renderer.destroy())

const box = (node: Rect) =>
  [node.x, node.y, node.width, node.height].map((value) => Math.round(value * 1000) / 1000)

function scene() {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  figma.setRenderer(renderer)
  const frame = figma.createFrame()
  frame.resize(200, 150)
  const shape = (
    kind: 'rect' | 'ellipse',
    rect: Rect,
    [horizontal, vertical]: Constraints,
    parent: FigmaNodeProxy = frame
  ) => {
    const node = kind === 'rect' ? figma.createRectangle() : figma.createEllipse()
    parent.appendChild(node)
    node.x = rect.x
    node.y = rect.y
    node.resize(rect.width, rect.height)
    node.constraints = { horizontal, vertical }
    return node
  }
  const pair = (rect: Constraints, ellipse: Constraints) => [
    shape('rect', { x: 20, y: 20, width: 40, height: 35 }, rect),
    shape('ellipse', { x: 45, y: 40, width: 30, height: 30 }, ellipse)
  ]
  const result = (boolean: FigmaNodeProxy) => {
    const measured = booleanResultBounds(renderer, graph)(getNodeOrThrow(graph, boolean.id))
    return measured && box(measured)
  }
  return { graph, figma, frame, shape, pair, result }
}

describe('a boolean in a resized frame', () => {
  test('takes the box Figma gives each operation, and its own box back', () => {
    const expected: Record<Operation, number[]> = {
      union: [20, 20, 115, 90],
      subtract: [20, 20, 100, 75],
      intersect: [45, 40, 75, 55],
      exclude: [20, 20, 115, 90]
    }
    for (const operation of Object.keys(expected) as Operation[]) {
      const { figma, frame, pair } = scene()
      const boolean = figma[operation](pair(['STRETCH', 'STRETCH'], ['STRETCH', 'STRETCH']), frame)
      const start = box(boolean)
      frame.resize(260, 190)
      expect([operation, box(boolean)]).toEqual([operation, expected[operation]])
      frame.resize(200, 150)
      expect([operation, box(boolean)]).toEqual([operation, start])
    }
  })

  test('in a group, with operands pinned to opposite corners, keeps the part left after the cut', () => {
    const { figma, frame, pair } = scene()
    const boolean = figma.subtract(pair(['MIN', 'MIN'], ['MAX', 'MAX']), frame)
    const group = figma.group([boolean], frame)
    const start = [box(boolean), box(group)]
    frame.resize(260, 190)
    expect([box(boolean), box(group)]).toEqual([
      [20, 20, 40, 35],
      [20, 20, 40, 35]
    ])
    frame.resize(200, 150)
    expect([box(boolean), box(group)]).toEqual(start)
  })

  test('falls back to its operands while an intersection is empty, then takes its result back', () => {
    const { figma, frame, pair } = scene()
    const boolean = figma.intersect(pair(['MIN', 'MIN'], ['MAX', 'MAX']), frame)
    expect(box(boolean)).toEqual([45, 40, 15, 15])
    frame.resize(260, 190)
    expect(box(boolean)).toEqual([20, 20, 115, 90])
    frame.resize(200, 150)
    expect(box(boolean)).toEqual([45, 40, 15, 15])
  })

  test('matches its result through six resizes to odd sizes and ends where it began', () => {
    const { figma, frame, pair, result } = scene()
    const boolean = figma.subtract(pair(['SCALE', 'SCALE'], ['STRETCH', 'MAX']), frame)
    const start = box(boolean)
    const sizes = [
      [237.3, 171.9],
      [213.7, 159.1],
      [311, 207.7],
      [281.3, 193.9],
      [399, 161]
    ]
    for (const [width, height] of sizes) {
      frame.resize(width, height)
      expect(box(boolean)).toEqual(result(boolean) ?? [])
    }
    frame.resize(200, 150)
    expect(box(boolean)).toEqual(start)
  })

  test('cut by a round stroke-only rectangle, matches its result at every size', () => {
    for (const weight of [30, 34, 40, 60]) {
      const { figma, frame, shape, result } = scene()
      const base = shape('rect', { x: 22, y: 10, width: 16, height: 100 }, ['MIN', 'STRETCH'])
      const cutter = shape('rect', { x: 0, y: 0, width: 60, height: 40 }, ['MIN', 'MIN'])
      cutter.fills = []
      cutter.cornerRadius = 20
      cutter.strokes = [{ type: 'SOLID', color: { r: 0, g: 0, b: 0 } }]
      cutter.strokeWeight = weight
      cutter.strokeAlign = 'INSIDE'
      const boolean = figma.subtract([base, cutter], frame)
      const start = box(boolean)
      for (const [width, height] of [
        [200, 300],
        [200, 120]
      ]) {
        frame.resize(width, height)
        expect([weight, box(boolean)]).toEqual([weight, result(boolean) ?? []])
      }
      frame.resize(200, 150)
      expect([weight, box(boolean)]).toEqual([weight, start])
    }
  })

  test('refits the groups around it to its result', () => {
    const { figma, frame, pair } = scene()
    const boolean = figma.subtract(pair(['STRETCH', 'STRETCH'], ['STRETCH', 'STRETCH']), frame)
    const inner = figma.group([boolean], frame)
    const outer = figma.group([inner], frame)
    const start = [box(boolean), box(inner), box(outer)]
    frame.resize(260, 190)
    expect([box(inner), box(outer)]).toEqual([
      [20, 20, 100, 75],
      [20, 20, 100, 75]
    ])
    frame.resize(200, 150)
    expect([box(boolean), box(inner), box(outer)]).toEqual(start)
  })

  test('keeps a boolean the resize did not touch, with the box it was saved with', () => {
    const { graph, frame } = scene()
    const savedWithOperandBox = graph.createNode('BOOLEAN_OPERATION', frame.id, {
      x: 30,
      y: 30,
      width: 60,
      height: 60,
      booleanOperation: 'SUBTRACT'
    })
    graph.createNode('RECTANGLE', savedWithOperandBox.id, { width: 60, height: 60 })
    graph.createNode('RECTANGLE', savedWithOperandBox.id, { x: 30, width: 30, height: 60 })
    frame.resize(260, 190)
    expect(box(getNodeOrThrow(graph, savedWithOperandBox.id))).toEqual([30, 30, 60, 60])
  })

  test('keeps the saved shape and box of a boolean without operands', () => {
    for (const constraint of ['MIN', 'MAX'] as const) {
      const { graph, frame } = scene()
      const fillGeometry = [{ windingRule: 'NONZERO' as const, commandsBlob: new Uint8Array([0]) }]
      const saved = graph.createNode('BOOLEAN_OPERATION', frame.id, {
        x: 120,
        y: 20,
        width: 40,
        height: 40,
        horizontalConstraint: constraint,
        verticalConstraint: constraint,
        fillGeometry
      })
      frame.resize(260, 190)
      const node = getNodeOrThrow(graph, saved.id)
      expect([constraint, box(node), node.fillGeometry.length]).toEqual([
        constraint,
        [120, 20, 40, 40],
        1
      ])
    }
  })

  test('measures vector operands at their new size when the renderer drew them before', () => {
    const { graph, frame } = scene()
    const boolean = measuredVectorSubtraction(graph, renderer, frame.id)
    frame.resize(260, 190)
    expect(box(getNodeOrThrow(graph, boolean.id))).toEqual([20, 20, 100, 40])
  })

  test('refits when only a layer inside a group operand moves', () => {
    const { figma, frame, shape, result } = scene()
    const base = shape('rect', { x: 40, y: 20, width: 60, height: 40 }, ['MIN', 'MIN'])
    const cutters = figma.group(
      [
        shape('rect', { x: 0, y: 20, width: 10, height: 40 }, ['MIN', 'MIN']),
        shape('rect', { x: 40, y: 20, width: 20, height: 40 }, ['MAX', 'MIN']),
        shape('rect', { x: 90, y: 20, width: 10, height: 40 }, ['MIN', 'MIN'])
      ],
      frame
    )
    const boolean = figma.subtract([base, cutters], frame)
    expect(box(boolean)).toEqual([60, 20, 30, 40])
    frame.resize(210, 150)
    expect([box(boolean), result(boolean)]).toEqual([
      [40, 20, 50, 40],
      [40, 20, 50, 40]
    ])
  })

  test('measures an operand after auto layout sizes its layers', () => {
    const { figma, frame, shape } = scene()
    const row = figma.createFrame()
    frame.appendChild(row)
    row.x = 50
    row.y = 20
    row.resize(100, 40)
    row.layoutMode = 'HORIZONTAL'
    row.primaryAxisSizingMode = 'FIXED'
    row.constraints = { horizontal: 'STRETCH', vertical: 'MIN' }
    const filling = figma.createRectangle()
    row.appendChild(filling)
    filling.resize(100, 40)
    filling.layoutGrow = 1
    const inside = shape('rect', { x: 50, y: 20, width: 10, height: 10 }, ['MIN', 'MIN'])
    const boolean = figma.union([row, inside], frame)
    expect(box(boolean)).toEqual([50, 20, 100, 40])
    frame.resize(300, 150)
    expect(box(boolean)).toEqual([50, 20, 200, 40])
  })
})
