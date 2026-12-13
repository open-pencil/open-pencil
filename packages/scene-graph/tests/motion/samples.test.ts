import { describe, expect, test } from 'bun:test'

import { simplifiedSamples } from '@open-pencil/scene-graph/motion'

const run = (values: number[][]) =>
  values.map((numbers, index) => ({ time: index / (values.length - 1), numbers }))

describe('simplifiedSamples', () => {
  test('a straight run keeps only its ends', () => {
    const kept = simplifiedSamples(run([[0], [1], [2], [3], [4]]))
    expect(kept.map((sample) => sample.time)).toEqual([0, 1])
  })

  test('a corner stays, and so do both ends', () => {
    const kept = simplifiedSamples(run([[0], [1], [2], [1], [0]]))
    expect(kept.map((sample) => sample.numbers[0])).toEqual([0, 2, 0])
  })

  test('a corner in one number stays though the other runs straight', () => {
    const kept = simplifiedSamples(
      run([
        [0, 0],
        [10, 1],
        [20, 2],
        [30, 1],
        [40, 0]
      ])
    )
    expect(kept.map((sample) => sample.time)).toEqual([0, 0.5, 1])
  })

  test('a stray within the tolerance of the range is left out', () => {
    const kept = simplifiedSamples(run([[0], [250.1], [500], [750], [1000]]))
    expect(kept).toHaveLength(2)
  })
})
