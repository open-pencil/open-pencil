import type { ThemeAppearance } from '@open-pencil/theme'

import { BUNDLED_THEMES } from './bundled'
import { BUILT_IN_THEMES, type ThemeDefinition } from './define'

/** Every theme a person can pick: the bundled ones, then their own. */
export function availableThemes(own: readonly ThemeDefinition[]): ThemeDefinition[] {
  return [...BUNDLED_THEMES, ...own]
}

/** The theme an appearance uses: the one picked for it, or its built-in theme if that is gone. */
export function chooseTheme(
  appearance: ThemeAppearance,
  id: string,
  themes: readonly ThemeDefinition[]
): ThemeDefinition {
  return (
    themes.find((candidate) => candidate.id === id && candidate.appearance === appearance) ??
    BUILT_IN_THEMES[appearance]
  )
}
