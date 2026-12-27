import { describe, expect, test } from 'bun:test'

import { parseWindowButtonLayout } from '@/app/shell/title-bar/layout'

describe('parseWindowButtonLayout', () => {
  test('puts the buttons after the colon on the right', () => {
    expect(parseWindowButtonLayout('appmenu:minimize,maximize,close')).toEqual({
      left: [],
      right: ['minimize', 'maximize', 'close']
    })
  })

  test('keeps the order and side of buttons on the left', () => {
    expect(parseWindowButtonLayout('close,minimize,maximize:')).toEqual({
      left: ['close', 'minimize', 'maximize'],
      right: []
    })
  })

  test('leaves out names without a button', () => {
    expect(parseWindowButtonLayout('icon,spacer:menu,close')).toEqual({
      left: [],
      right: ['close']
    })
  })

  test('shows no buttons for an empty layout', () => {
    expect(parseWindowButtonLayout('')).toEqual({ left: [], right: [] })
  })

  test('reads a layout without a colon as the left side', () => {
    expect(parseWindowButtonLayout('close')).toEqual({ left: ['close'], right: [] })
  })
})
