import { afterEach, describe, expect, test } from 'bun:test'

import { updateThemeChoice } from '@/app/settings/preferences/appearance'
import { appPreferences, DEFAULT_APP_PREFERENCES } from '@/app/settings/preferences/store'
import { themeFor } from '@/app/shell/theme'
import { customThemes } from '@/app/theme/custom'
import type { ThemeDefinition } from '@/app/theme/define'
import { parseThemeFile, themeFileText } from '@/app/theme/settings/files'
import { saveCustomTheme } from '@/app/theme/settings/themes'

const SEA: ThemeDefinition = {
  id: 'custom-sea',
  name: 'Sea',
  appearance: 'dark',
  colors: { background: '#0f2a33', accent: '#0d9488' },
  tokens: { border: '#21434f' },
  radius: 1.5,
  font: 'IBM Plex Sans',
  components: { button: { slots: { base: 'font-semibold' }, defaultVariants: { shape: 'pill' } } }
}

describe('theme files', () => {
  test('a theme comes back from its file under a new id', () => {
    const text = themeFileText(SEA)
    expect(text).not.toContain(SEA.id)
    const imported = parseThemeFile(text)
    expect(imported).toEqual({ ...SEA, id: expect.stringMatching(/^custom-[\da-f]{16}$/) })
    expect(imported?.id).not.toBe(SEA.id)
  })

  test('a file that holds no theme, or one with colors that are not hex, gives none', () => {
    const file = JSON.parse(themeFileText(SEA)) as unknown
    for (const text of [
      'not json',
      '{}',
      JSON.stringify({ ...(file as object), type: 'vscode-theme' }),
      JSON.stringify({
        type: 'open-pencil-theme',
        version: 1,
        theme: { ...SEA, colors: { accent: 'url(x)' } }
      }),
      // Short and translucent hex too: the boot splash reads six digits only.
      JSON.stringify({
        type: 'open-pencil-theme',
        version: 1,
        theme: { ...SEA, tokens: { canvas: '#abc' } }
      }),
      JSON.stringify({
        type: 'open-pencil-theme',
        version: 1,
        theme: { ...SEA, colors: { accent: '#0d9488ff' } }
      }),
      JSON.stringify({
        type: 'open-pencil-theme',
        version: 1,
        theme: { ...SEA, tokens: { notARole: '#000000' } }
      })
    ]) {
      expect(parseThemeFile(text)).toBeNull()
    }
  })
})

describe('the theme an appearance uses', () => {
  afterEach(() => {
    appPreferences.value = structuredClone(DEFAULT_APP_PREFERENCES)
    customThemes.value = []
  })

  test('is the one picked for it, a bundled one included', () => {
    saveCustomTheme(SEA)
    updateThemeChoice('dark', SEA.id)
    updateThemeChoice('light', 'paper')
    expect(themeFor('dark')).toEqual(SEA)
    expect(themeFor('light').id).toBe('paper')
  })

  test('falls back to the built-in theme when the picked one is gone or of the other appearance', () => {
    updateThemeChoice('dark', 'custom-gone')
    updateThemeChoice('light', 'midnight')
    expect(themeFor('dark').id).toBe('dark')
    expect(themeFor('light').id).toBe('light')
  })
})
