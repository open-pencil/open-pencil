import { describe, expect, test } from 'bun:test'

import { dashCycle, normalizeDashPattern } from '#core/canvas/strokes/draw'

describe('normalizeDashPattern', () => {
  test('preserves valid values and mirrors odd-length patterns', () => {
    expect(normalizeDashPattern([])).toEqual([])
    expect(normalizeDashPattern([8, 4])).toEqual([8, 4])
    expect(normalizeDashPattern([8])).toEqual([8, 8])
    expect(normalizeDashPattern([8, 4, 2])).toEqual([8, 4, 2, 8, 4, 2])
  })

  // Figma dashes [0, 10] as [10] and [5, 0, 3, 7] as [5, 3, 7]: a length of zero is dropped.
  test('drops lengths of zero, as Figma does', () => {
    expect(normalizeDashPattern([0, 4])).toEqual([4, 4])
    expect(normalizeDashPattern([0, 10, 0, 20])).toEqual([10, 20])
    expect(dashCycle([5, 0, 3, 7])).toEqual([5, 3, 7])
    expect(normalizeDashPattern([5, 0, 3, 7])).toEqual([5, 3, 7, 5, 3, 7])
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
