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

  test('moves the bar under a toolbar along the top edge', () => {
    expect(toolbarClearance(bar, box(32, 32, 360, 40), 'top', 'ltr')).toEqual({
      inline: 0,
      block: 44
    })
  })

  test('follows the size of the toolbar', () => {
    expect(toolbarClearance(bar, box(32, 32, 360, 60), 'top', 'ltr').block).toBe(64)
  })

  test('moves the bar beside a toolbar along the starting edge', () => {
    expect(toolbarClearance(bar, box(32, 32, 40, 360), 'left', 'ltr')).toEqual({
      inline: 44,
      block: 0
    })
    const mirrored = box(772, 28, 200, 34)
    expect(toolbarClearance(mirrored, box(928, 32, 40, 360), 'left', 'rtl')).toEqual({
      inline: 44,
      block: 0
    })
  })

  test('leaves the bar in its corner when the toolbar does not reach it', () => {
    expect(toolbarClearance(bar, box(400, 32, 360, 40), 'top', 'ltr')).toEqual({
      inline: 0,
      block: 0
    })
  })

  test('moves a bar long enough to reach a centered toolbar', () => {
    expect(toolbarClearance(box(28, 28, 500, 34), box(400, 32, 360, 40), 'top', 'ltr').block).toBe(
      44
    )
  })
})
