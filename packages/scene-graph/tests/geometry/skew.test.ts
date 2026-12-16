import { describe, expect, test } from 'bun:test'

import {
  getNodeLocalMatrix,
  localTransformFromWorld,
  type NodePlacement
} from '@open-pencil/scene-graph/coordinate'
import Matrix from '@open-pencil/scene-graph/matrix'

const rounded = (matrix: readonly number[]) =>
  matrix.map((value) => Math.round(value * 1e6) / 1e6 + 0)

const layer = (changes: Partial<NodePlacement> = {}): NodePlacement => ({
  type: 'RECTANGLE',
  x: 40,
  y: 30,
  width: 100,
  height: 60,
  rotation: 0,
  skew: 0,
  flipX: false,
  flipY: false,
  ...changes
})

describe('skewed placement', () => {
  test('leans the y axis about the centre and keeps both axes their length', () => {
    const matrix = getNodeLocalMatrix(layer({ skew: 30 }))
    expect(rounded([matrix[0], matrix[1], matrix[3], matrix[4]])).toEqual([1, 0.5, 0, 0.866025])
    expect(Matrix.mapPoint(matrix, { x: 50, y: 30 })).toEqual({ x: 90, y: 60 })
  })

  test('is read back from the matrix through turns and flips', () => {
    for (const type of ['RECTANGLE', 'LINE'] as const)
      for (const rotation of [0, 25, 90, -140])
        for (const skew of [-70, -30, 0, 12.5, 60])
          for (const flipX of [false, true])
            for (const flipY of [false, true]) {
              const node = layer({ type, rotation, skew, flipX, flipY })
              const matrix = getNodeLocalMatrix(node)
              const read = localTransformFromWorld(node, matrix, Matrix.identity())
              expect(read?.skew).toBeCloseTo(skew, 6)
              expect(rounded(getNodeLocalMatrix({ ...node, ...read }))).toEqual(rounded(matrix))
            }
  })

  test('takes the noise of a 32-bit transform as no skew', () => {
    const matrix = getNodeLocalMatrix(layer({ rotation: 33 })).map(Math.fround)
    expect(localTransformFromWorld(layer(), [...matrix], Matrix.identity())?.skew).toBe(0)
  })
})
