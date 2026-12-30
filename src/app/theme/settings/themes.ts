import { toRaw } from 'vue'

import { updateThemeChoice } from '@/app/settings/preferences/appearance'
import { appPreferences, DEFAULT_APP_PREFERENCES } from '@/app/settings/preferences/store'

import { clearThemeWriteError, customThemes, themeWriteFailed } from '../custom'
import type { ThemeDefinition } from '../define'

function stored(): ThemeDefinition[] {
  return toRaw(customThemes.value)
}

/** Writes the list and reports whether storage kept it; a refused write puts the old list back. */
function write(next: ThemeDefinition[]): boolean {
  const before = stored()
  clearThemeWriteError()
  customThemes.value = next
  if (!themeWriteFailed()) return true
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
