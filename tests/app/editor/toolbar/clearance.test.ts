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
      block: 44,
      room: null
    })
  })

  test('follows the size of the toolbar', () => {
    expect(toolbarClearance(bar, box(32, 32, 360, 60), 'top', 'ltr').block).toBe(64)
  })

  test('moves the bar beside a toolbar along the starting edge', () => {
    expect(toolbarClearance(bar, box(32, 32, 40, 360), 'left', 'ltr')).toEqual({
      inline: 44,
      block: 0,
      room: null
    })
    const mirrored = box(772, 28, 200, 34)
    expect(toolbarClearance(mirrored, box(928, 32, 40, 360), 'left', 'rtl')).toEqual({
      inline: 44,
      block: 0,
      room: null
    })
  })

  test('leaves the bar in its corner when the toolbar does not reach it', () => {
    expect(toolbarClearance(bar, box(400, 32, 360, 40), 'top', 'ltr')).toEqual({
      inline: 0,
      block: 0,
      room: null
    })
  })

  test('moves a bar long enough to reach a centered toolbar', () => {
    expect(toolbarClearance(box(28, 28, 500, 34), box(400, 32, 360, 40), 'top', 'ltr').block).toBe(
      44
    )
  })

  test('ends the bar before a toolbar along the far edge, however long the bar is', () => {
    const toolbar = box(928, 32, 40, 360)
    expect(toolbarClearance(bar, toolbar, 'right', 'ltr').room).toBe(900)
    expect(toolbarClearance(box(28, 28, 1200, 34), toolbar, 'right', 'ltr')).toEqual({
      inline: 0,
      block: 0,
      room: 900
    })
    expect(toolbarClearance(box(772, 28, 200, 34), box(32, 32, 40, 360), 'right', 'rtl').room).toBe(
      900
    )
  })

  test('leaves the bar alone when a side toolbar sits below it', () => {
    expect(toolbarClearance(bar, box(928, 200, 40, 360), 'right', 'ltr').room).toBeNull()
  })
})
