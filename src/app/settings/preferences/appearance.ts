// Changes to the appearance preferences: animations, accent, size, direction, title bar, and the theme each appearance uses.
import type { ThemeAppearance } from '@open-pencil/theme'

import type { AccentPreference } from '@/app/theme/accent/schema'

import {
  appPreferences,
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
