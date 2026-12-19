import { expect, test } from 'bun:test'

import { spreadPins } from '@/app/comments/spread'
import { COMMENT_PIN_SIZE } from '@/theme/comments'

test('a pair separates evenly around the count without moving its center', () => {
  const [a, b] = spreadPins(2, { x: 200, y: 120 }, { width: 400, height: 240 })
  expect(a.x + b.x).toBeCloseTo(400)
  expect(a.y + b.y).toBeCloseTo(240)
  expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(COMMENT_PIN_SIZE)
})

test.each([
  [25, 400, 240],
  [37, 400, 120],
  [37, 120, 400],
  [12, 400, 40]
])('%i pins stay selectable at the edge of a %i × %i canvas', (count, width, height) => {
  const pins = spreadPins(count, { x: width - 10, y: 20 }, { width, height })
  expect(pins).toHaveLength(count)
  for (const [i, pin] of pins.entries()) {
    expect(Math.min(pin.x, pin.y, width - pin.x, height - pin.y)).toBeGreaterThanOrEqual(
      COMMENT_PIN_SIZE / 2
    )
    for (const other of pins.slice(i + 1)) {
      expect(Math.hypot(pin.x - other.x, pin.y - other.y)).toBeGreaterThanOrEqual(COMMENT_PIN_SIZE)
    }
  }
})
