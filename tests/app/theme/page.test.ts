import { describe, expect, test } from 'bun:test'

import { parseColor } from '@open-pencil/scene-graph/color'

import { accentBaseColor, deriveAccentPalette, textSurfaces } from '@/app/theme/accent/palette'
import { availableThemes, chooseTheme } from '@/app/theme/choose'
import { resolveTheme, type ThemeDefinition } from '@/app/theme/define'
import { themeProperties } from '@/app/theme/page'
import { parseThemeChoices, type StoredThemeChoices } from '@/app/theme/stored'

const SEA: ThemeDefinition = {
  id: 'custom-sea',
  name: 'Sea',
  appearance: 'dark',
  colors: { background: '#0f2a33', accent: '#0d9488' }
}

describe('the theme a page uses', () => {
  test('is the one stored for its appearance, a bundled one or one of the own', () => {
    const themes = availableThemes([SEA])
    expect(chooseTheme('dark', SEA.id, themes)).toEqual(SEA)
    expect(chooseTheme('light', 'paper', themes).id).toBe('paper')
  })

  test('falls back to the built-in theme when the stored one is gone or of the other appearance', () => {
    const themes = availableThemes([SEA])
    expect(chooseTheme('dark', 'custom-gone', themes).id).toBe('dark')
    expect(chooseTheme('light', SEA.id, themes).id).toBe('light')
  })
})

describe('stored theme choices', () => {
  test('come out of the stored preferences, the rest of them left alone', () => {
    const stored = JSON.stringify({
      appearance: {
        animations: 'off',
        themes: { light: 'paper', dark: SEA.id },
        accent: { kind: 'preset', preset: 'green' }
      },
      files: { autosave: true }
    })
    expect(parseThemeChoices(stored)).toEqual({
      themes: { light: 'paper', dark: SEA.id },
      accent: { kind: 'preset', preset: 'green' }
    })
  })

  test('default field by field where nothing usable is stored', () => {
    const defaults: StoredThemeChoices = {
      themes: { light: 'light', dark: 'dark' },
      accent: { kind: 'theme' }
    }
    for (const stored of [null, 'not json', '[]', '{}', JSON.stringify({ appearance: 'dark' })]) {
      expect(parseThemeChoices(stored)).toEqual(defaults)
    }
    expect(
      parseThemeChoices(JSON.stringify({ appearance: { themes: { dark: 7 }, accent: 'teal' } }))
    ).toEqual(defaults)
  })
})

describe('the properties a page sets', () => {
  const theme = resolveTheme(SEA)
  const palette = (color: string) =>
    deriveAccentPalette(parseColor(color), 'dark', textSurfaces(theme.colors))

  test("are the theme's own when the accent is the theme's", () => {
    const base = accentBaseColor({ kind: 'theme' }, null, parseColor(theme.accent))
    expect(
      themeProperties(theme, deriveAccentPalette(base, 'dark', textSurfaces(theme.colors)), {
        kind: 'theme'
      })
    ).toEqual(theme.properties)
  })

  test("take a picked accent's family over the theme's", () => {
    const green = palette('#15803d')
    const properties = themeProperties(theme, green, { kind: 'preset', preset: 'green' })
    expect(properties['--color-accent']).toBe(green.tokens['--color-accent'])
    expect(properties['--color-panel']).toBe(theme.properties['--color-panel'])
  })
})
