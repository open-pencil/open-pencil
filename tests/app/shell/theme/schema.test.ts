import { describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import { resolveTheme, themeStyle } from '@/app/shell/theme/define'
import { themeDefinitionSchema } from '@/app/shell/theme/schema'

const parse = (theme: unknown) => v.safeParse(themeDefinitionSchema, theme)
const BASE = { id: 'custom-a', name: 'A', appearance: 'light' }

describe('a theme restyling components', () => {
  test('keeps slots, variants, compound variants, and defaults in the shape of the theme file', () => {
    const components = {
      button: {
        slots: { base: 'rounded-full font-semibold' },
        variants: { size: { sm: 'h-8 px-4' } },
        compoundVariants: [{ color: 'primary', variant: 'solid', class: 'shadow-sm' }],
        defaultVariants: { size: 'sm' }
      },
      tooltip: { slots: { content: 'rounded-lg' } }
    }
    const parsed = parse({ ...BASE, components })
    expect(parsed.success).toBe(true)
    expect(parsed.output).toEqual({ ...BASE, components })
  })

  test('drops what the app does not have, so a theme from another version still applies the rest', () => {
    const parsed = parse({
      ...BASE,
      components: {
        spaceship: { slots: { base: 'rounded-full' } },
        button: {
          slots: { base: 'rounded-full', wing: 'p-2' },
          variants: { size: { sm: 'h-8', huge: 'h-20' }, mood: { calm: 'opacity-50' } },
          compoundVariants: [{ size: 'huge', class: 'h-24' }],
          defaultVariants: { size: 'huge', mood: 'calm' }
        }
      }
    })
    expect(parsed.output).toMatchObject({
      components: {
        button: {
          slots: { base: 'rounded-full' },
          variants: { size: { sm: 'h-8' } },
          compoundVariants: [],
          defaultVariants: {}
        }
      }
    })
    expect(parsed.output).not.toHaveProperty('components.spaceship')
  })

  test('drops classes that could load something from the network, escaped or not', () => {
    const parsed = parse({
      ...BASE,
      components: {
        button: {
          slots: {
            base: 'rounded-full bg-[url(https://example.com/a.png)] [background:image-set(x)] bg-[u\\72l(x)] px-2'
          }
        }
      }
    })
    expect(parsed.output).toMatchObject({
      components: { button: { slots: { base: 'rounded-full px-2' } } }
    })
  })

  test('takes an interface font by name, and refuses one that could close the CSS value', () => {
    expect(parse({ ...BASE, font: 'IBM Plex Sans' }).success).toBe(true)
    for (const font of ['A"; color: red', 'A}', "A'", 'A\\B']) {
      expect(parse({ ...BASE, font }).success).toBe(false)
    }
  })
})

describe('resolving a theme', () => {
  test('sets the interface font and hands the component overrides on', () => {
    const components = { button: { slots: { base: 'rounded-full' } } }
    const resolved = resolveTheme({
      ...BASE,
      appearance: 'light',
      font: 'IBM Plex Sans',
      components
    })
    expect(resolved.properties['--font-interface']).toBe('"IBM Plex Sans"')
    expect(resolved.components).toEqual(components)
    expect(
      themeStyle({ ...BASE, appearance: 'light', font: 'IBM Plex Sans' })['--font-interface']
    ).toBe('"IBM Plex Sans"')
  })

  test('a theme without them sets no font and restyles nothing', () => {
    const resolved = resolveTheme({ ...BASE, appearance: 'dark' })
    expect(resolved.properties).not.toHaveProperty('--font-interface')
    expect(resolved.components).toEqual({})
  })
})
