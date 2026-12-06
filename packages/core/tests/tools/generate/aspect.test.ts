import { describe, expect, test } from 'bun:test'

import { closestAspectRatio } from '#core/tools/generate/aspect'

const OFFERED = ['1:1', '4:3', '3:4', '16:9', '9:16', '21:9'] as const

describe('closestAspectRatio', () => {
  test("picks the offered ratio nearest the layer's", () => {
    expect(closestAspectRatio(1920, 1080, OFFERED)).toBe('16:9')
    expect(closestAspectRatio(300, 400, OFFERED)).toBe('3:4')
    expect(closestAspectRatio(500, 510, OFFERED)).toBe('1:1')
    expect(closestAspectRatio(3000, 1000, OFFERED)).toBe('21:9')
  })

  test('weighs wide and tall alike', () => {
    // 2:1 sits between 16:9 and 21:9 in absolute terms but nearer 16:9 on a log scale.
    expect(closestAspectRatio(200, 100, OFFERED)).toBe('16:9')
    expect(closestAspectRatio(100, 200, ['1:1', '9:16'])).toBe('9:16')
  })

  test('takes the first for a size without area, and none from an empty list', () => {
    expect(closestAspectRatio(0, 100, OFFERED)).toBe('1:1')
    expect(closestAspectRatio(100, 100, [])).toBeUndefined()
  })
})
