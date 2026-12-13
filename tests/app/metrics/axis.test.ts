import { describe, expect, test } from 'bun:test'

import { countTicks } from '@/app/metrics/axis'

describe('count axis ticks', () => {
  test('step in round numbers past the tallest bar', () => {
    expect(countTicks(2422)).toEqual([0, 1000, 2000, 3000])
    expect(countTicks(10367)).toEqual([0, 5000, 10000, 15000])
    expect(countTicks(180)).toEqual([0, 50, 100, 150, 200])
  })

  test('never step below one, and give an empty chart an axis', () => {
    expect(countTicks(3)).toEqual([0, 1, 2, 3])
    expect(countTicks(0)).toEqual([0, 1])
  })
})
