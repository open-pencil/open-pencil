import { describe, expect, test } from 'bun:test'

import { sizeFieldValue } from '@/components/properties/layout/size/use'

describe('a size field', () => {
  test('shows a relative share to two decimals, as Figma shows every panel number', () => {
    expect(sizeFieldValue(218.5, { percent: 68.28125, basis: 'PARENT' })).toBe(68.28)
    expect(sizeFieldValue(640, { percent: 400 / 9, basis: 'VIEWPORT' })).toBe(44.44)
  })

  test('shows a size to two decimals when the axis takes no share', () => {
    expect(sizeFieldValue(100 / 3, null)).toBe(33.33)
  })
})
