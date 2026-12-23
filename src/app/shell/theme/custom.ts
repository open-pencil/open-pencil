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
/** Why the last write of the list failed, until the next one; storage that is full refuses it. */
let lastWriteError: unknown = null

export const customThemes = useLocalStorage<ThemeDefinition[]>(STORAGE_KEY, [], {
  // Written as it changes, so a save knows at once whether the theme was kept.
  flush: 'sync',
  onError: (error) => {
    lastWriteError = error
    console.warn('Could not keep the themes on this device', error)
  },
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

/** Writes the list and reports whether storage kept it; a refused write puts the old list back. */
function write(next: ThemeDefinition[]): boolean {
  const before = stored()
  lastWriteError = null
  customThemes.value = next
  if (lastWriteError === null) return true
  customThemes.value = before
  return false
}

/**
 * Adds a theme of the person's own, or replaces the one with its id, and reports whether it was
 * kept; a theme moved to the other appearance stops being the choice of the one that used it.
 */
export function saveCustomTheme(theme: ThemeDefinition): boolean {
  const list = stored()
  const previous = list.find((candidate) => candidate.id === theme.id)
  const kept = write(
    previous
      ? list.map((candidate) => (candidate.id === theme.id ? theme : candidate))
      : [...list, theme]
  )
  if (!kept) return false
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
  return true
}

/**
 * Removes a theme of the person's own and reports whether storage let it go; only then does an
 * appearance that used it go back to its built-in theme.
 */
export function deleteCustomTheme(id: string): boolean {
  if (!write(stored().filter((theme) => theme.id !== id))) return false
  const { themes } = appPreferences.value.appearance
  for (const appearance of ['light', 'dark'] as const) {
    if (themes[appearance] === id) {
      updateThemeChoice(appearance, DEFAULT_APP_PREFERENCES.appearance.themes[appearance])
    }
  }
  return true
}
