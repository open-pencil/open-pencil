import { describe, test, expect } from 'bun:test'

import {
  computeAbsoluteBounds,
  computeBounds,
  coordinateBounds,
  pointBounds,
  transformedRectBounds
} from '@open-pencil/scene-graph/geometry'
import Matrix from '@open-pencil/scene-graph/matrix'
import type { Vector } from '@open-pencil/scene-graph/primitives'

describe('computeBounds', () => {
  test('empty iterable returns zero rect', () => {
    expect(computeBounds([])).toEqual({ x: 0, y: 0, width: 0, height: 0 })
  })

  test('single rect returns itself', () => {
    const r = { x: 10, y: 20, width: 30, height: 40 }
    expect(computeBounds([r])).toEqual(r)
  })

  test('multiple rects returns union', () => {
    const result = computeBounds([
      { x: 0, y: 0, width: 100, height: 100 },
      { x: 50, y: 50, width: 100, height: 100 }
    ])
    expect(result).toEqual({ x: 0, y: 0, width: 150, height: 150 })
  })

  test('disjoint rects returns union spanning both', () => {
    const result = computeBounds([
      { x: 0, y: 0, width: 10, height: 10 },
      { x: 100, y: 100, width: 10, height: 10 }
    ])
    expect(result).toEqual({ x: 0, y: 0, width: 110, height: 110 })
  })
})

describe('computeAbsoluteBounds', () => {
  const idPos = (id: string) => {
    const map: Record<string, Vector> = {
      a: { x: 10, y: 20 },
      b: { x: 50, y: 60 },
      c: { x: 0, y: 0 }
    }
    return map[id] ?? { x: 0, y: 0 }
  }

  test('empty iterable returns zero rect', () => {
    expect(computeAbsoluteBounds([], idPos)).toEqual({ x: 0, y: 0, width: 0, height: 0 })
  })

  test('single node returns its bounds', () => {
    const result = computeAbsoluteBounds([{ id: 'a', width: 30, height: 40 }], idPos)
    expect(result).toEqual({ x: 10, y: 20, width: 30, height: 40 })
  })

  test('multiple nodes returns union', () => {
    const result = computeAbsoluteBounds(
      [
        { id: 'a', width: 30, height: 40 },
        { id: 'b', width: 20, height: 20 }
      ],
      idPos
    )
    expect(result).toEqual({ x: 10, y: 20, width: 60, height: 60 })
  })
})

describe('pointBounds', () => {
  test('no points have no box', () => {
    expect(pointBounds([])).toBeNull()
  })

  test('points span their extremes', () => {
    expect(
      pointBounds([
        { x: 5, y: -2 },
        { x: -3, y: 8 },
        { x: 1, y: 1 }
      ])
    ).toEqual({ minX: -3, minY: -2, maxX: 5, maxY: 8 })
  })
})

describe('coordinateBounds', () => {
  test('no coordinates have no box', () => {
    expect(coordinateBounds([])).toBeNull()
  })

  test('reads coordinates as x, y pairs', () => {
    expect(coordinateBounds([5, -2, -3, 8, 1, 1])).toEqual({ minX: -3, minY: -2, maxX: 5, maxY: 8 })
  })
})

describe('transformedRectBounds', () => {
  test('the identity keeps the rect', () => {
    expect(
      transformedRectBounds(Matrix.identity(), { x: 10, y: 20, width: 30, height: 40 })
    ).toEqual({ minX: 10, minY: 20, maxX: 40, maxY: 60 })
  })

  test('a quarter turn swaps the sides', () => {
    // Rotates 90° clockwise about the origin: (x, y) → (-y, x).
    const quarterTurn = [0, -1, 0, 1, 0, 0, 0, 0, 1]
    expect(transformedRectBounds(quarterTurn, { x: 0, y: 0, width: 100, height: 50 })).toEqual({
      minX: -50,
      minY: 0,
      maxX: 0,
      maxY: 100
    })
  })
})
