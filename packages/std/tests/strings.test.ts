import { describe, expect, test } from 'bun:test'

import { compareCodeUnits } from '#std/strings'

describe('compareCodeUnits', () => {
  test('orders by code unit, whatever the locale would say', () => {
    expect(['b', 'aa', 'Fills', 'fills', 'é', 'z'].sort(compareCodeUnits)).toEqual([
      'Fills',
      'aa',
      'b',
      'fills',
      'z',
      'é'
    ])
  })

  test('is zero only for equal strings', () => {
    expect(compareCodeUnits('a', 'a')).toBe(0)
    expect(compareCodeUnits('a', 'A')).toBe(1)
    expect(compareCodeUnits('', 'a')).toBe(-1)
  })
})
