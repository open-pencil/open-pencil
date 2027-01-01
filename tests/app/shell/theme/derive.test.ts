import { describe, expect, test } from 'bun:test'

import { contrastRatio, parseColor, rgbaToOkHCL } from '@open-pencil/scene-graph/color'
import { minOf } from '@open-pencil/std/arrays'
import { appearanceColors, type ThemeAppearance, type ThemeColors } from '@open-pencil/theme'

import { textSurfaces } from '@/app/shell/accent/palette'
import { BUILT_IN_THEMES, resolveTheme } from '@/app/shell/theme/define'
import { deriveThemeColors, type ThemeSeeds } from '@/app/shell/theme/derive'

const APPEARANCES: ThemeAppearance[] = ['dark', 'light']

/** Picks a theme author might make, including ones whose text would not read as given. */
const SEEDS: Record<ThemeAppearance, ThemeSeeds[]> = {
  dark: [
    { background: '#1b2333', accent: '#8b5cf6' },
    { background: '#000000', text: '#ffffff', accent: '#22c55e' },
    { background: '#3b2f2a', text: '#6b5f58' },
    { background: '#2d1b3d', text: '#e9d5ff', accent: '#f472b6' }
  ],
  light: [
    { background: '#fdf6e3', text: '#586e75', accent: '#b58900' },
    { background: '#ffffff', text: '#cccccc' },
    { background: '#e8f0ff', accent: '#0ea5e9' },
    { background: '#f5f5f4', text: '#1c1917', accent: '#dc2626' }
  ]
}

function lightness(color: string): number {
  return rgbaToOkHCL(parseColor(color)).l
}

function worstOn(color: string, colors: ThemeColors): number {
  return minOf(textSurfaces(colors).map((surface) => contrastRatio(parseColor(color), surface)))
}

describe('theme colors', () => {
  test.each(APPEARANCES)('the %s theme gives back its own colors', (appearance) => {
    const reference = appearanceColors[appearance]
    expect(deriveThemeColors(appearance)).toEqual(reference)
    const seeds = {
      background: reference.background,
      text: reference.text,
      accent: reference.accent
    }
    expect(deriveThemeColors(appearance, seeds)).toEqual(reference)
    expect(resolveTheme(BUILT_IN_THEMES[appearance]).properties).toEqual({})
  })

  test.each(APPEARANCES)(
    'text in a derived %s theme reads at AA on every surface',
    (appearance) => {
      for (const seeds of SEEDS[appearance]) {
        const colors = deriveThemeColors(appearance, seeds)
        for (const role of ['text', 'textMuted', 'primary'] as const) {
          expect(
            worstOn(colors[role], colors),
            `${role} on ${JSON.stringify(seeds)}`
          ).toBeGreaterThanOrEqual(4.5)
        }
        expect(
          contrastRatio(parseColor(colors.onAccent), parseColor(colors.accent))
        ).toBeGreaterThanOrEqual(4.5)
      }
    }
  )

  test('status colors and component marks read on a background that takes their own color', () => {
    for (const background of ['#fa8585', '#ffb314', '#4ade80', '#bb8cff']) {
      const colors = deriveThemeColors('dark', { background })
      for (const role of ['error', 'warning', 'success', 'component', 'slot'] as const) {
        expect(worstOn(colors[role], colors), `${role} on ${background}`).toBeGreaterThanOrEqual(
          4.5
        )
      }
    }
  })

  test('text reads on a hovered field too', () => {
    const colors = deriveThemeColors('dark', { background: '#2a2a2a', text: '#a1a1a1' })
    for (const role of ['text', 'textMuted'] as const) {
      expect(
        contrastRatio(parseColor(colors[role]), parseColor(colors.fieldHover))
      ).toBeGreaterThanOrEqual(4.5)
    }
  })

  test('text moves whichever way reads best, on mid-gray panels too', () => {
    for (const [appearance, seeds] of [
      ['dark', { background: '#6b6b6b', text: '#7a7a7a' }],
      ['light', { background: '#8c8c8c', text: '#9a9a9a' }],
      ['dark', { background: '#5a4a6a', text: '#655575' }]
    ] as const) {
      const colors = deriveThemeColors(appearance, seeds)
      const surfaces = [...textSurfaces(colors), parseColor(colors.fieldHover)]
      const worstOf = (color: string) =>
        minOf(surfaces.map((surface) => contrastRatio(parseColor(color), surface)))
      // Panels on both sides of the middle may leave no color at AA on all of them; the text is
      // then as readable as black or white would be, whichever reads better.
      const best = Math.max(worstOf('#000000'), worstOf('#ffffff'))
      expect(worstOf(colors.textMuted), JSON.stringify(seeds)).toBeGreaterThanOrEqual(
        Math.min(4.5, best * 0.95)
      )
    }
  })

  test('shades keep their order around a new background', () => {
    for (const seeds of SEEDS.dark) {
      const colors = deriveThemeColors('dark', seeds)
      // Nothing is darker than a black panel, so its canvas is black too.
      expect(lightness(colors.canvas)).toBeLessThanOrEqual(lightness(colors.background))
      expect(lightness(colors.field)).toBeGreaterThan(lightness(colors.background))
    }
    for (const seeds of SEEDS.light) {
      const colors = deriveThemeColors('light', seeds)
      expect(lightness(colors.canvas)).toBeLessThan(lightness(colors.background))
      expect(lightness(colors.border)).toBeLessThan(lightness(colors.background))
    }
  })

  test('a gray shade takes the hue of a tinted background', () => {
    const colors = deriveThemeColors('dark', { background: '#1b2333' })
    const hue = rgbaToOkHCL(parseColor('#1b2333')).h
    // Eight bits a channel move the hue of so faint a tint by up to a degree or two.
    expect(Math.abs(rgbaToOkHCL(parseColor(colors.field)).h - hue)).toBeLessThan(2)
    expect(colors.text).toBe(appearanceColors.dark.text)
  })

  test('text stays stronger than muted text when the picked text is too faint', () => {
    const colors = deriveThemeColors('dark', { background: '#3b2f2a', text: '#6b5f58' })
    expect(worstOn(colors.text, colors)).toBeGreaterThanOrEqual(7)
    expect(lightness(colors.text)).toBeGreaterThan(lightness(colors.textMuted))
  })

  test('text stays as picked when it reads at AA, short of AAA', () => {
    // About 5.7:1 on the darkest of these surfaces, a hovered row.
    const colors = deriveThemeColors('light', { background: '#fdf6e3', text: '#4a5d63' })
    expect(colors.text).toBe('#4a5d63')
  })

  test("a selected row keeps the accent's hue on a tinted panel", () => {
    const colors = deriveThemeColors('dark', { background: '#3b2f2a' })
    const accent = rgbaToOkHCL(parseColor(colors.accent)).h
    expect(Math.abs(rgbaToOkHCL(parseColor(colors.selectedMuted)).h - accent)).toBeLessThan(20)
  })

  test('a faintly tinted background still tints its shades', () => {
    const colors = deriveThemeColors('light', { background: '#f1f5ef' })
    const sage = rgbaToOkHCL(parseColor('#f1f5ef')).h
    expect(Math.abs(rgbaToOkHCL(parseColor(colors.canvas)).h - sage)).toBeLessThan(15)
  })

  test("the built-in grays' own tint gives way to a tinted background's hue", () => {
    const colors = deriveThemeColors('light', { background: '#fdf6e3' })
    const cream = rgbaToOkHCL(parseColor('#fdf6e3')).h
    for (const role of ['border', 'backgroundMuted', 'hover', 'field'] as const) {
      expect(Math.abs(rgbaToOkHCL(parseColor(colors[role])).h - cream), role).toBeLessThan(15)
    }
  })

  test('an exact color wins over the derived one', () => {
    const colors = deriveThemeColors('dark', { background: '#1b2333' }, { border: '#ff0000' })
    expect(colors.border).toBe('#ff0000')
  })
})

describe('resolved themes', () => {
  test('a theme sets only the properties that differ from its appearance', () => {
    const { properties } = resolveTheme({
      id: 'sea',
      name: 'Sea',
      appearance: 'dark',
      colors: { accent: '#0d9488' }
    })
    expect(Object.keys(properties).sort()).toEqual(
      expect.arrayContaining(['--color-accent', '--color-primary'])
    )
    expect(properties['--color-panel']).toBeUndefined()
  })

  test('the radius scales every corner, bare `rounded` included', () => {
    const { properties } = resolveTheme({
      id: 'round',
      name: 'Round',
      appearance: 'light',
      radius: 2
    })
    expect(properties['--radius']).toBe('0.5rem')
    expect(properties['--radius-md']).toBe('0.75rem')
    expect(
      resolveTheme({ id: 'square', name: 'Square', appearance: 'light', radius: 0 }).properties[
        '--radius-xl'
      ]
    ).toBe('0rem')
  })
})
