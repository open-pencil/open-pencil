import {
  appearanceColors,
  THEME_COLOR_TOKENS,
  type ThemeAppearance,
  type ThemeColorRole,
  type ThemeColors
} from '@open-pencil/theme'

import type { ThemeOverrides } from '@/components/ui/theming'

import { deriveThemeColors, type ThemeSeeds } from './derive'

/** A theme: an appearance, the few colors it picks, and anything it sets exactly. */
export interface ThemeDefinition {
  /** Stable across renames; settings store it. */
  id: string
  name: string
  appearance: ThemeAppearance
  /** The colors the rest derive from; the appearance's own where left out. */
  colors?: ThemeSeeds
  /** Exact colors by role, over the derived ones. */
  tokens?: Partial<ThemeColors>
  /** Scales every corner radius: 1 is as designed, 0 square, 2 twice as round. */
  radius?: number
  /** The font family of the interface, by name; the canvas keeps the document's fonts. */
  font?: string
  /**
   * How the theme restyles the shared components, in the shape of their own theme files: classes
   * for slots and variants, compound variants, and default variants, as Nuxt UI's `app.config`.
   */
  components?: ThemeOverrides
}

export interface ResolvedTheme {
  appearance: ThemeAppearance
  colors: ThemeColors
  /** The accent the theme picked, which its accent family derives from. */
  accent: string
  /** The custom properties that turn the appearance's stylesheet into this theme. */
  properties: Readonly<Record<string, string>>
  /** The theme's restyling of the shared components, empty when it has none. */
  components: ThemeOverrides
}

/** The custom property the interface takes its font family from (`src/app.css`). */
export const INTERFACE_FONT_PROPERTY = '--font-interface'

/** A font family name as a CSS value; the theme schema allows no quote or backslash in it. */
function fontValue(family: string): string {
  return `"${family}"`
}

/** Tailwind's corner radii in rem, which `tokens.css` keeps; `--radius` is bare `rounded`. */
const RADII_REM: Readonly<Record<string, number>> = {
  '--radius': 0.25,
  '--radius-xs': 0.125,
  '--radius-sm': 0.25,
  '--radius-md': 0.375,
  '--radius-lg': 0.5,
  '--radius-xl': 0.75,
  '--radius-2xl': 1,
  '--radius-3xl': 1.5,
  '--radius-4xl': 2
}

/** The built-in theme of each appearance. */
export const BUILT_IN_THEMES: Readonly<Record<ThemeAppearance, ThemeDefinition>> = {
  dark: { id: 'dark', name: 'Dark', appearance: 'dark' },
  light: { id: 'light', name: 'Light', appearance: 'light' }
}

export function resolveTheme(theme: ThemeDefinition): ResolvedTheme {
  const colors = deriveThemeColors(theme.appearance, theme.colors, theme.tokens)
  const reference = appearanceColors[theme.appearance]
  const properties: Record<string, string> = {}
  for (const [role, token] of Object.entries(THEME_COLOR_TOKENS)) {
    const value = colors[role as ThemeColorRole]
    if (value !== reference[role as ThemeColorRole]) properties[token] = value
  }
  const radius = theme.radius ?? 1
  if (radius !== 1) {
    for (const [token, rem] of Object.entries(RADII_REM)) properties[token] = `${rem * radius}rem`
  }
  if (theme.font) properties[INTERFACE_FONT_PROPERTY] = fontValue(theme.font)
  return {
    appearance: theme.appearance,
    colors,
    accent: theme.colors?.accent ?? reference.accent,
    properties,
    components: theme.components ?? {}
  }
}

/**
 * Every color and corner radius of a theme as custom properties, for an element that shows the
 * theme apart from the page's own, such as a preview in Settings.
 */
export function themeStyle(theme: ThemeDefinition): Record<string, string> {
  const { colors } = resolveTheme(theme)
  const style: Record<string, string> = { 'color-scheme': theme.appearance }
  for (const [role, token] of Object.entries(THEME_COLOR_TOKENS)) {
    style[token] = colors[role as ThemeColorRole]
  }
  const radius = theme.radius ?? 1
  for (const [token, rem] of Object.entries(RADII_REM)) style[token] = `${rem * radius}rem`
  if (theme.font) style[INTERFACE_FONT_PROPERTY] = fontValue(theme.font)
  return style
}
