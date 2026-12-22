// Changes to the appearance preferences: animations, accent, size, direction, title bar, and themes.
import type { ThemeAppearance } from '@open-pencil/theme'

import type { AccentPreference } from '@/app/shell/accent/schema'
import type { ThemeDefinition } from '@/app/shell/theme/define'

import {
  appPreferences,
  DEFAULT_APP_PREFERENCES,
  storedPreferences,
  type AnimationPreference,
  type InterfaceScale,
  type WindowFrame
} from './store'

export function updateAnimationPreference(animations: AnimationPreference): void {
  appPreferences.value = {
    ...storedPreferences(),
    appearance: { ...storedPreferences().appearance, animations }
  }
}

export function updateAccentPreference(accent: AccentPreference): void {
  appPreferences.value = {
    ...storedPreferences(),
    appearance: { ...storedPreferences().appearance, accent }
  }
}

export function updateInterfaceScale(interfaceScale: InterfaceScale): void {
  appPreferences.value = {
    ...storedPreferences(),
    appearance: { ...storedPreferences().appearance, interfaceScale }
  }
}

export function updateMirrorInterface(mirrorInterface: boolean): void {
  appPreferences.value = {
    ...storedPreferences(),
    appearance: { ...storedPreferences().appearance, mirrorInterface }
  }
}

export function updateWindowFrame(windowFrame: WindowFrame): void {
  appPreferences.value = {
    ...storedPreferences(),
    appearance: { ...storedPreferences().appearance, windowFrame }
  }
}

export function updateThemeChoice(appearance: ThemeAppearance, id: string): void {
  const appearancePreferences = storedPreferences().appearance
  appPreferences.value = {
    ...storedPreferences(),
    appearance: {
      ...appearancePreferences,
      themes: { ...appearancePreferences.themes, [appearance]: id }
    }
  }
}

/** Adds a theme of the person's own, or replaces the one with its id. */
export function saveCustomTheme(theme: ThemeDefinition): void {
  const appearance = storedPreferences().appearance
  const list = appearance.customThemes
  const customThemes = list.some((candidate) => candidate.id === theme.id)
    ? list.map((candidate) => (candidate.id === theme.id ? theme : candidate))
    : [...list, theme]
  appPreferences.value = { ...storedPreferences(), appearance: { ...appearance, customThemes } }
}

/** Removes a theme of the person's own; an appearance that used it goes back to its built-in theme. */
export function deleteCustomTheme(id: string): void {
  const appearance = storedPreferences().appearance
  const themes = { ...appearance.themes }
  if (themes.light === id) themes.light = DEFAULT_APP_PREFERENCES.appearance.themes.light
  if (themes.dark === id) themes.dark = DEFAULT_APP_PREFERENCES.appearance.themes.dark
  appPreferences.value = {
    ...storedPreferences(),
    appearance: {
      ...appearance,
      themes,
      customThemes: appearance.customThemes.filter((theme) => theme.id !== id)
    }
  }
}
