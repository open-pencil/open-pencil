import { expect, test } from 'bun:test'

import { spreadPins } from '@/app/comments/spread'
import { COMMENT_PIN_SIZE } from '@/theme/comments'

test('a pair separates evenly around the count without moving its center', () => {
  const [a, b] = spreadPins(2, { x: 200, y: 120 }, { width: 400, height: 240 })
  expect(a.x + b.x).toBeCloseTo(400)
  expect(a.y + b.y).toBeCloseTo(240)
  expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(COMMENT_PIN_SIZE)
})

test('all pins fit inside a short canvas even at the edge', () => {
  const size = { width: 400, height: 240 }
  const pins = spreadPins(25, { x: 390, y: 20 }, size)
  expect(pins).toHaveLength(25)
  for (const [i, pin] of pins.entries()) {
    expect(Math.min(pin.x, pin.y, size.width - pin.x, size.height - pin.y)).toBeGreaterThanOrEqual(
      COMMENT_PIN_SIZE / 2
    )
    for (const other of pins.slice(i + 1)) {
      expect(Math.hypot(pin.x - other.x, pin.y - other.y)).toBeGreaterThanOrEqual(COMMENT_PIN_SIZE)
    }
  }
})
