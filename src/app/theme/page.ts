import type { AccentPalette } from './accent/palette'
import type { AccentPreference } from './accent/schema'
import type { ResolvedTheme } from './define'

/**
 * The custom properties a page sets for its theme: the theme's own, and over them the accent family
 * when the person picked an accent other than the theme's.
 */
export function themeProperties(
  theme: ResolvedTheme,
  palette: AccentPalette,
  accent: AccentPreference
): Record<string, string> {
  if (accent.kind === 'theme') return { ...theme.properties }
  return { ...theme.properties, ...palette.tokens }
}

/** The custom properties set on the page last, removed when the next set leaves them out. */
let applied: string[] = []

/** Sets the theme's properties on the page, and removes those the theme before set and this does not. */
export function applyThemeProperties(properties: Record<string, string>): void {
  const style = document.documentElement.style
  for (const property of applied) {
    if (!(property in properties)) style.removeProperty(property)
  }
  for (const [property, value] of Object.entries(properties)) style.setProperty(property, value)
  applied = Object.keys(properties)
}
