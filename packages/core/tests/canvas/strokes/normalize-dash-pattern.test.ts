import { describe, expect, test } from 'bun:test'

import { normalizeDashPattern } from '#core/canvas/strokes/draw'

describe('normalizeDashPattern', () => {
  test('preserves valid values and mirrors odd-length patterns', () => {
    expect(normalizeDashPattern([])).toEqual([])
    expect(normalizeDashPattern([8, 4])).toEqual([8, 4])
    expect(normalizeDashPattern([8])).toEqual([8, 8])
    expect(normalizeDashPattern([8, 4, 2])).toEqual([8, 4, 2, 8, 4, 2])
    expect(normalizeDashPattern([0, 4])).toEqual([0, 4])
  })

  test('draws lengths Skia refuses as a solid line', () => {
    expect(normalizeDashPattern([0])).toEqual([])
    expect(normalizeDashPattern([0, 0])).toEqual([])
    expect(normalizeDashPattern([8, -4])).toEqual([])
    expect(normalizeDashPattern([8, Number.NaN])).toEqual([])
    expect(normalizeDashPattern([8, Number.POSITIVE_INFINITY])).toEqual([])
    // As 32-bit floats these are zero, and a sum past the largest.
    expect(normalizeDashPattern([1e-50, 1e-50])).toEqual([])
    expect(normalizeDashPattern([3e38])).toEqual([])
  })
})
