import type { ThemeAppearance } from '@open-pencil/theme'

import { BUILT_IN_THEMES, type ThemeDefinition } from './define'

/** Themes OpenPencil ships besides its own Dark and Light, for a person to start from. */
export const BUNDLED_THEMES: readonly ThemeDefinition[] = [
  BUILT_IN_THEMES.light,
  {
    id: 'paper',
    name: 'Paper',
    appearance: 'light',
    colors: { background: '#fdf6e3', text: '#3b4d53', accent: '#b58900' }
  },
  {
    id: 'mist',
    name: 'Mist',
    appearance: 'light',
    colors: { background: '#eef3fb', accent: '#0284c7' },
    radius: 1.5
  },
  BUILT_IN_THEMES.dark,
  {
    id: 'midnight',
    name: 'Midnight',
    appearance: 'dark',
    colors: { background: '#1b2333', accent: '#8b5cf6' }
  },
  {
    id: 'ember',
    name: 'Ember',
    appearance: 'dark',
    colors: { background: '#2b2420', text: '#f2e8df', accent: '#ea580c' }
  }
]

/** The bundled themes of one appearance, its built-in theme first. */
export function bundledThemes(appearance: ThemeAppearance): ThemeDefinition[] {
  return BUNDLED_THEMES.filter((theme) => theme.appearance === appearance)
}
