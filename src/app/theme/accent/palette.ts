import { maxBy } from 'es-toolkit'

import type { SelectionTheme } from '@open-pencil/core/canvas'
import { SELECTION_COLOR } from '@open-pencil/core/constants'
import {
  colorToHex,
  contrastRatio,
  okhclToRGBA,
  parseColor,
  rgbaToOkHCL
} from '@open-pencil/scene-graph/color'
import { WHITE } from '@open-pencil/scene-graph/constants'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { minOf } from '@open-pencil/std/arrays'
import { appearanceColors, type ThemeAppearance, type ThemeColors } from '@open-pencil/theme'

import type { AccentPreference, AccentPreset } from './schema'

export const DEFAULT_ACCENT_PRESET: AccentPreset = 'blue'
/** The theme's own accent, which a preset, a custom color, or the system's replaces. */
export const DEFAULT_ACCENT: Readonly<AccentPreference> = { kind: 'theme' }

/** Base colors dark enough that white text reads on every accent surface in both themes. */
export const ACCENT_PRESET_COLORS: Readonly<Record<AccentPreset, string>> = {
  blue: '#2563EB',
  purple: '#9333EA',
  pink: '#BE185D',
  red: '#B91C1C',
  orange: '#C2410C',
  yellow: '#A16207',
  green: '#15803D',
  graphite: '#52525B'
}

export type AccentTheme = ThemeAppearance

/** The interface tokens an accent recolors, by CSS custom property. */
export const ACCENT_TOKENS = [
  '--color-accent',
  '--color-panel-focus',
  '--color-panel-selected',
  '--color-panel-selected-muted',
  '--color-primary',
  '--color-on-accent',
  '--color-on-primary'
] as const
export type AccentToken = (typeof ACCENT_TOKENS)[number]

type DerivedToken = Exclude<AccentToken, '--color-on-accent' | '--color-on-primary'>

/**
 * The default blue family of each built-in theme. Every other accent keeps each token's
 * lightness, chroma and hue relation to the base, so a new accent looks like the default one.
 */
const REFERENCE_BASE = parseColor(ACCENT_PRESET_COLORS.blue)

function referenceTokens(theme: AccentTheme): Readonly<Record<DerivedToken, string>> {
  const colors = appearanceColors[theme]
  return {
    '--color-accent': colors.accent,
    '--color-panel-focus': colors.focus,
    '--color-panel-selected': colors.selected,
    '--color-panel-selected-muted': colors.selectedMuted,
    '--color-primary': colors.primary
  }
}

/** Lightness band a base is held in, so a near-black or near-white pick still shows its controls. */
export const ACCENT_LIGHTNESS_RANGE = { min: 0.4, max: 0.75 } as const

/** WCAG AA contrast for normal text, which every accent's text keeps against its surface. */
export const ACCENT_TEXT_CONTRAST = 4.5

/** Lightness steps tried, nearest first and up to 0.3, when a color's text would fall short of that contrast. */
const LIGHTNESS_SHIFTS = Array.from({ length: 121 }, (_, index) =>
  index % 2 === 0 ? index / 2 / 200 : -(index + 1) / 2 / 200
)

/** The interface's dark text: inverted text in the dark theme and the text of the light one. */
const INK = parseColor(appearanceColors.dark.textInverted)

/**
 * The surfaces text such as a link sits on: the panel, the secondary panel, a hovered row or table
 * header, and a field.
 */
export function textSurfaces(colors: ThemeColors): Color[] {
  return [colors.background, colors.backgroundMuted, colors.hover, colors.field].map((value) =>
    parseColor(value)
  )
}

export interface AccentPalette {
  /** Hex values for each recolored CSS custom property. */
  tokens: Record<AccentToken, string>
  /** Canvas selection chrome, the same in both themes, with the interface's accent text color. */
  selection: SelectionTheme
}

/**
 * The color an accent family derives from; the system accent is `system`, the desktop's accent,
 * or the default where the desktop has none, and the theme's is `theme`, the theme's picked accent.
 */
export function accentBaseColor(
  preference: AccentPreference,
  system: Color | null = null,
  theme: Color = parseColor(ACCENT_PRESET_COLORS[DEFAULT_ACCENT_PRESET])
): Color {
  if (preference.kind === 'theme') return theme
  if (preference.kind === 'preset') return parseColor(ACCENT_PRESET_COLORS[preference.preset])
  if (preference.kind === 'system')
    return system ?? parseColor(ACCENT_PRESET_COLORS[DEFAULT_ACCENT_PRESET])
  return parseColor(preference.color)
}

function clampLightness(lightness: number): number {
  return Math.min(ACCENT_LIGHTNESS_RANGE.max, Math.max(ACCENT_LIGHTNESS_RANGE.min, lightness))
}

/**
 * Moves a reference token the way `base` differs from the default blue, in OkLCH, plus `shift`
 * in lightness. A tint keeps its own lightness, since it is a shade of the panel behind it rather
 * than of the accent.
 */
function relateTo(base: Color, shift: number): (reference: Color, tint?: boolean) => Color {
  const from = rgbaToOkHCL(REFERENCE_BASE)
  const to = rgbaToOkHCL(base)
  const lightness = clampLightness(to.l) - from.l + shift
  const chroma = to.c / from.c
  const hue = to.h - from.h
  return (reference, tint = false) => {
    const color = rgbaToOkHCL(reference)
    const related = okhclToRGBA({
      l: tint ? color.l : color.l + lightness,
      c: color.c * chroma,
      h: color.h + hue,
      a: 1
    })
    // Rounded to the hex the stylesheet receives, so contrast is checked on what is drawn.
    return parseColor(colorToHex(related))
  }
}

function worstContrast(text: Color, surfaces: Color[]): number {
  return minOf(surfaces.map((surface) => contrastRatio(text, surface)))
}

/** White or ink, whichever reads worst-case better on every surface the text sits on. */
function accentForeground(surfaces: Color[]): Color {
  return maxBy([WHITE, INK], (text) => worstContrast(text, surfaces))
}

function surfaces(base: Color, theme: AccentTheme, shift: number) {
  const relate = relateTo(base, shift)
  const reference = referenceTokens(theme)
  return {
    relate,
    reference,
    accent: relate(parseColor(reference['--color-accent'])),
    selected: relate(parseColor(reference['--color-panel-selected'])),
    primary: relate(parseColor(reference['--color-primary']))
  }
}

/** How readable a family's fills are: the text on its accent and on a selected row. */
function fillContrast({ accent, selected }: ReturnType<typeof surfaces>): number {
  const fills = [accent, selected]
  return worstContrast(accentForeground(fills), fills)
}

/** How readable primary is, both as text on the panels and as a fill under its own text. */
function primaryContrast(primary: Color, panels: readonly Color[]): number {
  return Math.min(
    worstContrast(primary, [...panels]),
    worstContrast(accentForeground([primary]), [primary])
  )
}

/**
 * The accent family for `theme`, derived from one base color, for text on `panels`. When its text would fall short of
 * {@link ACCENT_TEXT_CONTRAST}, the family moves by the smallest lightness shift that reaches it.
 * Primary moves on its own, since it is also text on the panel: a light accent's fills can stay
 * light while its links darken enough to read on a white panel.
 */
export function deriveAccentPalette(
  base: Color,
  theme: AccentTheme,
  panels: readonly Color[] = textSurfaces(appearanceColors[theme])
): AccentPalette {
  const families = LIGHTNESS_SHIFTS.map((shift) => surfaces(base, theme, shift))
  const readable = (contrast: (candidate: ReturnType<typeof surfaces>) => number) =>
    families.find((candidate) => contrast(candidate) >= ACCENT_TEXT_CONTRAST) ??
    maxBy(families, contrast) ??
    surfaces(base, theme, 0)
  const family = readable(fillContrast)
  const { primary } = readable((candidate) => primaryContrast(candidate.primary, panels))
  const { relate, reference, accent, selected } = family
  const foreground = accentForeground([accent, selected])
  return {
    tokens: {
      '--color-accent': colorToHex(accent),
      '--color-panel-focus': colorToHex(relate(parseColor(reference['--color-panel-focus']))),
      '--color-panel-selected': colorToHex(selected),
      '--color-panel-selected-muted': colorToHex(
        relate(parseColor(reference['--color-panel-selected-muted']), true)
      ),
      '--color-primary': colorToHex(primary),
      '--color-on-accent': colorToHex(foreground),
      '--color-on-primary': colorToHex(accentForeground([primary]))
    },
    selection: { color: relate(SELECTION_COLOR), foreground }
  }
}
