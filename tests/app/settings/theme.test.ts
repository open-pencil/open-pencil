import { describe, expect, test } from 'bun:test'

import { DEFAULT_THEME, resolveAppTheme } from '@/app/settings/theme'

describe('stored theme', () => {
  test('keep a chosen theme whatever the system prefers', () => {
    expect(resolveAppTheme('dark', false)).toBe('dark')
    expect(resolveAppTheme('light', true)).toBe('light')
  })

  test('follow the system when set to auto', () => {
    expect(resolveAppTheme('auto', true)).toBe('dark')
    expect(resolveAppTheme('auto', false)).toBe('light')
  })

  test('follow the system before a theme is chosen, or for a value that is not one', () => {
    expect(DEFAULT_THEME).toBe('auto')
    expect(resolveAppTheme(null, false)).toBe('light')
    expect(resolveAppTheme(null, true)).toBe('dark')
    expect(resolveAppTheme('sepia', false)).toBe('light')
  })
})
