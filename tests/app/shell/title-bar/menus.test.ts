import { describe, expect, test } from 'bun:test'

import { menusBelongInTabBar } from '@/app/shell/title-bar/menus'

describe('menusBelongInTabBar', () => {
  test('shows the menu on a window-controls title bar', () => {
    expect(menusBelongInTabBar('window-controls')).toBe(true)
  })

  test('keeps the native menu on macOS and on a system title bar', () => {
    expect(menusBelongInTabBar('traffic-lights')).toBe(false)
    expect(menusBelongInTabBar('system')).toBe(false)
  })
})
