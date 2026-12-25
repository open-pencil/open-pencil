import { afterEach, describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import { updateThemeChoice } from '@/app/settings/preferences/appearance'
import { appPreferences, DEFAULT_APP_PREFERENCES } from '@/app/settings/preferences/store'
import { customThemes } from '@/app/theme/custom'
import { customThemesSchema } from '@/app/theme/schema'
import { deleteCustomTheme, saveCustomTheme } from '@/app/theme/settings/themes'

afterEach(() => {
  appPreferences.value = structuredClone(DEFAULT_APP_PREFERENCES)
  customThemes.value = []
})

describe("one's own themes", () => {
  test('each theme that reads is kept and the rest drop alone', () => {
    const good = { id: 'custom-a', name: 'Sea', appearance: 'dark', colors: { accent: '#0D9488' } }
    const read = (stored: unknown) => v.parse(customThemesSchema, stored)
    expect(
      read([
        good,
        { ...good, id: 'custom-b', colors: { background: 'red' } },
        { ...good, id: 'custom-c', appearance: 'sepia' },
        'theme'
      ])
    ).toEqual([{ ...good, appearance: 'dark', colors: { accent: '#0d9488' } }])
  })

  test('are kept apart from the preferences, which hold only the choice', () => {
    const sea = { id: 'custom-sea', name: 'Sea', appearance: 'dark' } as const
    const before = JSON.stringify(appPreferences.value)
    saveCustomTheme(sea)
    expect(customThemes.value).toEqual([sea])
    expect(JSON.stringify(appPreferences.value)).toBe(before)
  })

  test('save adds or replaces a theme, and deleting it hands its appearance back', () => {
    const sea = { id: 'custom-sea', name: 'Sea', appearance: 'dark' } as const
    saveCustomTheme(sea)
    updateThemeChoice('dark', sea.id)
    saveCustomTheme({ ...sea, name: 'Deep sea' })
    expect(customThemes.value).toEqual([{ ...sea, name: 'Deep sea' }])
    expect(appPreferences.value.appearance.themes).toEqual({ light: 'light', dark: sea.id })
    deleteCustomTheme(sea.id)
    expect(customThemes.value).toEqual([])
    expect(appPreferences.value.appearance.themes).toEqual({ light: 'light', dark: 'dark' })
  })

  test("a theme moved to the other appearance stops being the old one's choice", () => {
    const sea = { id: 'custom-sea', name: 'Sea', appearance: 'dark' } as const
    saveCustomTheme(sea)
    updateThemeChoice('dark', sea.id)
    saveCustomTheme({ ...sea, appearance: 'light' })
    expect(appPreferences.value.appearance.themes).toEqual({ light: 'light', dark: 'dark' })
  })
})
