import { omitBy } from 'es-toolkit/object'

import {
  colorToHex,
  contrastRatio,
  okhclToRGBA,
  parseColor,
  rgbaToOkHCL
} from '@open-pencil/scene-graph/color'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { minOf } from '@open-pencil/std/arrays'
import {
  appearanceColors,
  type ThemeAppearance,
  type ThemeColorRole,
  type ThemeColors
} from '@open-pencil/theme'

import {
  ACCENT_TEXT_CONTRAST,
  deriveAccentPalette,
  textSurfaces,
  type AccentToken
} from '@/app/shell/accent/palette'

/** The colors a theme picks; every other color of its appearance follows them. */
export interface ThemeSeeds {
  /** Panels, dialogs, and menus. */
  background?: string
  text?: string
  accent?: string
}

/** Shades of the background: surfaces, fields, borders, the canvas, and the rulers' ground. */
const BACKGROUND_ROLES = [
  'backgroundMuted',
  'canvas',
  'field',
  'fieldHover',
  'input',
  'hover',
  'border',
  'textInverted',
  'checkerboard',
  'checkerboardMuted',
  'rulerBackground',
  'rulerTick'
] as const satisfies readonly ThemeColorRole[]

/** Shades of the text. */
const TEXT_ROLES = ['textMuted', 'rulerText'] as const satisfies readonly ThemeColorRole[]

/**
 * Text keeps AA contrast on every surface it sits on, as picked when it already does. Text that has
 * to move goes on to AAA, so it stays apart from muted text, which only needs AA.
 */
const READABLE_CONTRAST: Readonly<Partial<Record<ThemeColorRole, number>>> = {
  text: 7,
  textMuted: ACCENT_TEXT_CONTRAST,
  // Statuses and the component marks are text on the panels as well, as a status label is.
  error: ACCENT_TEXT_CONTRAST,
  warning: ACCENT_TEXT_CONTRAST,
  success: ACCENT_TEXT_CONTRAST,
  component: ACCENT_TEXT_CONTRAST,
  slot: ACCENT_TEXT_CONTRAST
}

const ACCENT_ROLES: Readonly<Record<AccentToken, ThemeColorRole>> = {
  '--color-accent': 'accent',
  '--color-panel-focus': 'focus',
  '--color-panel-selected': 'selected',
  '--color-panel-selected-muted': 'selectedMuted',
  '--color-primary': 'primary',
  '--color-on-accent': 'onAccent',
  '--color-on-primary': 'onPrimary'
}

/** Below this OkLCH chroma a color is gray, and its hue means nothing. */
const GRAY_CHROMA = 0.01
/** A background this faintly tinted still gives its shades its hue, as a cream or a sage does. */
const TINTED_CHROMA = 0.003

function hex(color: Color): string {
  return colorToHex(color).toLowerCase()
}

function same(a: string, b: string): boolean {
  return hex(parseColor(a)) === hex(parseColor(b))
}

/**
 * Moves `reference` the way `to` differs from `from`, in OkLCH: the same change of lightness and
 * chroma, and of hue when both have one. Where `from` is gray, its shades' faint tints are the
 * built-in theme's own, so they take `to`'s hue instead.
 */
function relate(reference: string, from: string, to: string): string {
  const shade = rgbaToOkHCL(parseColor(reference))
  const before = rgbaToOkHCL(parseColor(from))
  const after = rgbaToOkHCL(parseColor(to))
  let hue = shade.h
  if (after.c >= TINTED_CHROMA) {
    hue = before.c < GRAY_CHROMA || shade.c < GRAY_CHROMA ? after.h : shade.h + after.h - before.h
  }
  const color = okhclToRGBA({
    l: Math.min(1, Math.max(0, shade.l + after.l - before.l)),
    c: Math.max(0, shade.c + after.c - before.c),
    h: hue,
    a: 1
  })
  return hex(color)
}

function lightness(color: string): number {
  return rgbaToOkHCL(parseColor(color)).l
}

function lighten(color: string, by: number): string {
  const { l, c, h } = rgbaToOkHCL(parseColor(color))
  return hex(okhclToRGBA({ l: Math.min(1, Math.max(0, l + by)), c, h, a: 1 }))
}

/**
 * `text` as it is if it reads at AA on every surface, or else the nearest lightness that reaches
 * `contrast`, searched both lighter and darker; short of that, the most readable one found.
 */
function readable(text: string, surfaces: readonly Color[], contrast: number): string {
  const worst = (color: Color) => minOf(surfaces.map((surface) => contrastRatio(color, surface)))
  const color = parseColor(text)
  if (worst(color) >= ACCENT_TEXT_CONTRAST) return text
  const { l, c, h } = rgbaToOkHCL(color)
  let best = color
  for (let step = 1; step <= 100; step++) {
    const candidates = [l + step / 100, l - step / 100]
      .filter((lightness) => lightness >= 0 && lightness <= 1)
      .map((lightness) => parseColor(hex(okhclToRGBA({ l: lightness, c, h, a: 1 }))))
    const reaching = candidates.find((candidate) => worst(candidate) >= contrast)
    if (reaching) return hex(reaching)
    for (const candidate of candidates) if (worst(candidate) > worst(best)) best = candidate
  }
  return hex(best)
}

/**
 * Every color of a theme from the few it picks. Each derived color keeps its relation to the
 * built-in theme of the same appearance, so the built-in seeds give back its colors exactly; text
 * is then moved until it reads on the theme's surfaces, and the accent family is derived as
 * an accent picked in Settings is. `tokens` sets any color exactly, over what is derived.
 */
export function deriveThemeColors(
  appearance: ThemeAppearance,
  seeds: ThemeSeeds = {},
  tokens: Partial<ThemeColors> = {}
): ThemeColors {
  const reference = appearanceColors[appearance]
  const colors: Record<ThemeColorRole, string> = { ...reference }
  const background = seeds.background ?? reference.background
  const text = seeds.text ?? reference.text
  const backgroundMoved = !same(background, reference.background)
  const textMoved = !same(text, reference.text)
  if (backgroundMoved) {
    colors.background = hex(parseColor(background))
    for (const role of BACKGROUND_ROLES) {
      colors[role] = relate(reference[role], reference.background, background)
    }
  }
  if (textMoved) {
    colors.text = hex(parseColor(text))
    for (const role of TEXT_ROLES) colors[role] = relate(reference[role], reference.text, text)
  }
  const surfaces = textSurfaces(colors)
  if (backgroundMoved || textMoved) {
    // A hovered or focused field carries the same text, though primary text, which the accent
    // family keeps readable, never sits on it.
    const textOn = [...surfaces, parseColor(colors.fieldHover)]
    for (const [role, contrast] of Object.entries(READABLE_CONTRAST)) {
      colors[role as ThemeColorRole] = readable(colors[role as ThemeColorRole], textOn, contrast)
    }
  }
  const accent = seeds.accent ?? reference.accent
  if (backgroundMoved || !same(accent, reference.accent)) {
    const { tokens: family } = deriveAccentPalette(parseColor(accent), appearance, surfaces)
    for (const [token, role] of Object.entries(ACCENT_ROLES)) {
      colors[role] = family[token as AccentToken].toLowerCase()
    }
    // A selected row's tint is a shade of the panel in the accent's hue: it follows the
    // background's lightness only.
    if (backgroundMoved) {
      colors.selectedMuted = lighten(
        colors.selectedMuted,
        lightness(background) - lightness(reference.background)
      )
    }
  }
  return { ...colors, ...omitBy(tokens, (value) => value === undefined) }
}
