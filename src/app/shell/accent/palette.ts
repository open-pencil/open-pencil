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

import type { AccentPreference, AccentPreset } from './schema'

export const DEFAULT_ACCENT_PRESET: AccentPreset = 'blue'
export const DEFAULT_ACCENT: Readonly<AccentPreference> = {
  kind: 'preset',
  preset: DEFAULT_ACCENT_PRESET
}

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

export type AccentTheme = 'dark' | 'light'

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
 * The default blue family as `src/app.css` defines it. Every other accent keeps each token's
 * lightness, chroma and hue relation to the base, so a new accent looks like the default one.
 */
const REFERENCE_BASE = parseColor(ACCENT_PRESET_COLORS.blue)
const REFERENCE_TOKENS: Readonly<Record<AccentTheme, Readonly<Record<DerivedToken, string>>>> = {
  dark: {
    '--color-accent': '#2563EB',
    '--color-panel-focus': '#3B82F6',
    '--color-panel-selected': '#2F6FDD',
    '--color-panel-selected-muted': '#353B46',
    '--color-primary': '#60A5FA'
  },
  light: {
    '--color-accent': '#2563EB',
    '--color-panel-focus': '#2563EB',
    '--color-panel-selected': '#2563EB',
    '--color-panel-selected-muted': '#E5E7EB',
    '--color-primary': '#1D4ED8'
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

/** The interface's dark text, `--color-inverted` in the dark theme and `--color-surface` in light. */
const INK = parseColor('#1F2328')

/**
 * The surfaces primary text such as a link sits on in each theme, from `packages/theme/src/tokens.css`:
 * the panel, the secondary panel, a hovered row or table header, and a field.
 */
const TEXT_SURFACES: Readonly<Record<AccentTheme, readonly Color[]>> = {
  dark: ['#2A2A2A', '#242424', '#353535', '#383838'].map((hex) => parseColor(hex)),
  light: ['#FFFFFF', '#F7F8FA', '#EEF1F5', '#F0F1F3'].map((hex) => parseColor(hex))
}

export interface AccentPalette {
  /** Hex values for each recolored CSS custom property. */
  tokens: Record<AccentToken, string>
  /** Canvas selection chrome, the same in both themes, with the interface's accent text color. */
  selection: SelectionTheme
}

/**
 * The color an accent family derives from; the system accent is `system`, the desktop's accent,
 * or the default where the desktop has none.
 */
export function accentBaseColor(preference: AccentPreference, system: Color | null = null): Color {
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
  const reference = REFERENCE_TOKENS[theme]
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
function primaryContrast(primary: Color, theme: AccentTheme): number {
  return Math.min(
    worstContrast(primary, [...TEXT_SURFACES[theme]]),
    worstContrast(accentForeground([primary]), [primary])
  )
}

/**
 * The accent family for `theme`, derived from one base color. When its text would fall short of
 * {@link ACCENT_TEXT_CONTRAST}, the family moves by the smallest lightness shift that reaches it.
 * Primary moves on its own, since it is also text on the panel: a light accent's fills can stay
 * light while its links darken enough to read on a white panel.
 */
export function deriveAccentPalette(base: Color, theme: AccentTheme): AccentPalette {
  const families = LIGHTNESS_SHIFTS.map((shift) => surfaces(base, theme, shift))
  const readable = (contrast: (candidate: ReturnType<typeof surfaces>) => number) =>
    families.find((candidate) => contrast(candidate) >= ACCENT_TEXT_CONTRAST) ??
    maxBy(families, contrast) ??
    surfaces(base, theme, 0)
  const family = readable(fillContrast)
  const { primary } = readable((candidate) => primaryContrast(candidate.primary, theme))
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
