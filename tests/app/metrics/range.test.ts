import { describe, expect, test } from 'bun:test'

import { coveredPhrase, presetRange } from '@/app/metrics/range'

describe('metrics range phrases', () => {
  const week = presetRange('7d', '2026-12-12')

  test('a number covering every day of the range uses the range phrase', () => {
    const days = ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09']
    expect(coveredPhrase(week, 4, days)).toBe('in the last 7 days')
  })

  test('a number stopping at the last finished day names the days it covers', () => {
    expect(coveredPhrase(week, 7, ['2026-12-06', '2026-12-11'])).toBe('Dec 6 – Dec 11')
    expect(coveredPhrase(week, 7, ['2026-12-11'])).toBe('on Dec 11')
  })
})
