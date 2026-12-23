import { useLocalStorage } from '@vueuse/core'
import * as v from 'valibot'
import { toRaw } from 'vue'

import { updateThemeChoice } from '@/app/settings/preferences/appearance'
import { appPreferences, DEFAULT_APP_PREFERENCES } from '@/app/settings/preferences/store'

import type { ThemeDefinition } from './define'
import { customThemesSchema } from './schema'

const STORAGE_KEY = 'open-pencil:themes:v1'

/**
 * The themes a person made or imported, kept on this device under their own key: they are content,
 * and a write of them can neither carry stale settings nor fail a settings write. Every read, one
 * from another tab included, goes through the schema, which keeps each theme that reads.
 */
export const customThemes = useLocalStorage<ThemeDefinition[]>(STORAGE_KEY, [], {
  serializer: {
    read: (text) => {
      const parsed = v.safeParse(v.pipe(v.string(), v.parseJson(), customThemesSchema), text)
      return parsed.success ? parsed.output : []
    },
    write: (themes) => JSON.stringify(themes)
  }
})

function stored(): ThemeDefinition[] {
  return toRaw(customThemes.value)
}

/**
 * Adds a theme of the person's own, or replaces the one with its id; a theme moved to the other
 * appearance stops being the choice of the one that used it.
 */
export function saveCustomTheme(theme: ThemeDefinition): void {
  const list = stored()
  const previous = list.find((candidate) => candidate.id === theme.id)
  customThemes.value = previous
    ? list.map((candidate) => (candidate.id === theme.id ? theme : candidate))
    : [...list, theme]
  if (
    previous &&
    previous.appearance !== theme.appearance &&
    appPreferences.value.appearance.themes[previous.appearance] === theme.id
  ) {
    updateThemeChoice(
      previous.appearance,
      DEFAULT_APP_PREFERENCES.appearance.themes[previous.appearance]
    )
  }
}

/** Removes a theme of the person's own; an appearance that used it goes back to its built-in theme. */
export function deleteCustomTheme(id: string): void {
  const { themes } = appPreferences.value.appearance
  for (const appearance of ['light', 'dark'] as const) {
    if (themes[appearance] === id) {
      updateThemeChoice(appearance, DEFAULT_APP_PREFERENCES.appearance.themes[appearance])
    }
  }
  customThemes.value = stored().filter((theme) => theme.id !== id)
}
