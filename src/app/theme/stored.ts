import { useLocalStorage } from '@vueuse/core'
import * as v from 'valibot'

import { PREFERENCES_STORAGE_KEY } from '@/app/settings/preferences/key'

import { accentPreferenceSchema, type AccentPreference } from './accent/schema'

export interface StoredThemeChoices {
  themes: { light: string; dark: string }
  accent: AccentPreference
}

const DEFAULT_CHOICES: StoredThemeChoices = {
  themes: { light: 'light', dark: 'dark' },
  accent: { kind: 'theme' }
}

/** The part of the stored preferences a page needs for its theme, each field defaulting alone. */
const storedChoicesSchema = v.object({
  appearance: v.fallback(
    v.object({
      themes: v.fallback(
        v.object({
          light: v.fallback(v.string(), DEFAULT_CHOICES.themes.light),
          dark: v.fallback(v.string(), DEFAULT_CHOICES.themes.dark)
        }),
        () => ({ ...DEFAULT_CHOICES.themes })
      ),
      accent: v.fallback(accentPreferenceSchema, () => ({ ...DEFAULT_CHOICES.accent }))
    }),
    () => ({ themes: { ...DEFAULT_CHOICES.themes }, accent: { ...DEFAULT_CHOICES.accent } })
  )
})

/** Reads the theme choices out of stored preferences, or the defaults where they hold none. */
export function parseThemeChoices(text: string | null): StoredThemeChoices {
  const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), storedChoicesSchema), text)
  return parsed.success ? parsed.output.appearance : structuredClone(DEFAULT_CHOICES)
}

/**
 * The theme choices the editor stored, for a page served beside it, such as a Cloud server's,
 * which follows them without loading the preferences store. Read only: the page never writes them.
 */
export const storedThemeChoices = useLocalStorage<StoredThemeChoices>(
  PREFERENCES_STORAGE_KEY,
  structuredClone(DEFAULT_CHOICES),
  {
    writeDefaults: false,
    serializer: { read: parseThemeChoices, write: (value) => JSON.stringify(value) }
  }
)
