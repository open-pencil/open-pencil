import { describe, expect, test } from 'bun:test'

import { toolbarClearance } from '@/app/editor/toolbar/clearance'

const box = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  right: left + width,
  bottom: top + height
})

describe('toolbarClearance', () => {
  const bar = box(28, 28, 200, 34)

  test('moves a toolbar in the same corner under the bar, whichever way it runs', () => {
    expect(toolbarClearance(box(32, 32, 360, 40), bar, 8)).toBe(38)
    expect(toolbarClearance(box(32, 32, 40, 360), bar, 8)).toBe(38)
  })

  test('follows the size of the bar', () => {
    expect(toolbarClearance(box(32, 32, 360, 40), box(28, 28, 300, 51), 12)).toBe(59)
  })

  test('leaves a toolbar the bar does not reach', () => {
    expect(toolbarClearance(box(400, 32, 360, 40), bar, 8)).toBe(0)
    expect(toolbarClearance(box(32, 700, 360, 40), bar, 8)).toBe(0)
  })

  test('moves a centered toolbar once a long document name reaches it', () => {
    expect(toolbarClearance(box(400, 32, 360, 40), box(28, 28, 500, 34), 8)).toBe(38)
  })
})
