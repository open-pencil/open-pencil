import { describe, expect, mock, test } from 'bun:test'

import { SamplingSlots } from '#core/canvas/renderer/sampling-slots'

function sampled(min: number, max: number) {
  return { picture: { delete: mock() }, samplingDetail: { min, max } }
}

describe('SamplingSlots', () => {
  test('a picture replaces the ones whose detail ranges it overlaps', () => {
    const slots = new SamplingSlots()
    const coarse = sampled(0, 2)
    const fine = sampled(2, 4)
    slots.put(coarse)
    slots.put(fine)
    const spanning = sampled(1, 3)
    slots.put(spanning)

    expect(coarse.picture.delete).toHaveBeenCalledTimes(1)
    expect(fine.picture.delete).toHaveBeenCalledTimes(1)
    expect(slots.size).toBe(1)
    expect(slots.at(1.5)).toBe(spanning)
    expect(slots.at(3.5)).toBeUndefined()
  })

  test('keeps four detail regimes and evicts the one used least recently', () => {
    const slots = new SamplingSlots()
    const regimes = [0, 1, 2, 3].map((min) => sampled(min, min + 1))
    for (const regime of regimes) {
      slots.put(regime)
    }
    expect(slots.at(0.5)).toBe(regimes[0])
    slots.put(sampled(4, 5))

    expect(slots.size).toBe(4)
    expect(regimes.map((regime) => regime.picture.delete.mock.calls.length)).toEqual([0, 1, 0, 0])
    expect(slots.at(1.5)).toBeUndefined()
  })

  test('latest follows lookups and falls back to the next recent picture when dropped', () => {
    const slots = new SamplingSlots()
    const first = sampled(0, 1)
    const second = sampled(1, 2)
    slots.put(first)
    slots.put(second)
    expect(slots.latest).toBe(second)

    expect(slots.at(0.5)).toBe(first)
    expect(slots.latest).toBe(first)

    slots.drop(first)
    expect(first.picture.delete).toHaveBeenCalledTimes(1)
    expect(slots.latest).toBe(second)

    slots.release()
    expect(second.picture.delete).toHaveBeenCalledTimes(1)
    expect(slots.latest).toBeUndefined()
    expect(slots.size).toBe(0)
  })
})
