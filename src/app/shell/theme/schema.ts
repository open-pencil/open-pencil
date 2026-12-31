import * as v from 'valibot'

import { THEME_COLOR_TOKENS, type ThemeColorRole } from '@open-pencil/theme'

import type { ThemeOverrides } from '@/components/ui/theming'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'
import type { ComponentTheme } from '@/components/ui/theming/types'

import { safeClasses } from './classes/candidates'

const ROLES = Object.keys(THEME_COLOR_TOKENS) as [ThemeColorRole, ...ThemeColorRole[]]

/** Longer names do not fit a theme card, and settings drop a theme whose name is longer. */
export const THEME_NAME_MAX_LENGTH = 80

/**
 * A theme's color as six-digit lowercase hex, the one form the page and the boot splash both read;
 * any other CSS would reach the page unchecked.
 */
const themeColorSchema = v.pipe(v.string(), v.regex(/^#[\da-f]{6}$/i), v.toLowerCase())

export const themeSeedsSchema = v.object({
  background: v.optional(themeColorSchema),
  text: v.optional(themeColorSchema),
  accent: v.optional(themeColorSchema)
})

/** A class list a theme gives a slot or variant, with any class that could load something dropped. */
const themeClassesSchema = v.pipe(v.string(), v.maxLength(4000), v.transform(safeClasses))
/** Classes for a whole component, or for some of its slots. */
const variantClassesSchema = v.union([themeClassesSchema, v.record(v.string(), themeClassesSchema)])
const variantValueSchema = v.union([v.string(), v.boolean()])

const componentOverrideSchema = v.object({
  slots: v.optional(v.record(v.string(), themeClassesSchema)),
  variants: v.optional(v.record(v.string(), v.record(v.string(), variantClassesSchema))),
  compoundVariants: v.optional(
    v.array(v.objectWithRest({ class: variantClassesSchema }, variantValueSchema))
  ),
  defaultVariants: v.optional(v.record(v.string(), variantValueSchema))
})
type ComponentOverride = v.InferOutput<typeof componentOverrideSchema>

/** The parts a component's theme has, and the values each of its variants takes. */
function componentShape(theme: ComponentTheme) {
  const slots = new Set(Object.keys(theme.slots ?? { base: '' }))
  const variants = new Map(
    Object.entries(theme.variants ?? {}).map(([name, values]) => [
      name,
      new Set(Object.keys(values))
    ])
  )
  return { slots, variants }
}

function knownValue(values: ReadonlySet<string> | undefined, value: string | boolean): boolean {
  return values?.has(String(value)) ?? false
}

/** Keeps only what the component has: a theme written for another version still applies the rest. */
function keepKnown(theme: ComponentTheme, override: ComponentOverride): ComponentOverride {
  const { slots, variants } = componentShape(theme)
  const slotClasses = (classes: string | Record<string, string>) =>
    typeof classes === 'string'
      ? classes
      : Object.fromEntries(Object.entries(classes).filter(([slot]) => slots.has(slot)))
  const kept: ComponentOverride = {}
  if (override.slots) {
    kept.slots = Object.fromEntries(
      Object.entries(override.slots).filter(([slot]) => slots.has(slot))
    )
  }
  if (override.variants) {
    kept.variants = Object.fromEntries(
      Object.entries(override.variants)
        .filter(([name]) => variants.has(name))
        .map(([name, values]) => [
          name,
          Object.fromEntries(
            Object.entries(values)
              .filter(([value]) => knownValue(variants.get(name), value))
              .map(([value, classes]) => [value, slotClasses(classes)])
          )
        ])
    )
  }
  if (override.compoundVariants) {
    kept.compoundVariants = override.compoundVariants
      .filter((compound) =>
        Object.entries(compound).every(
          ([name, value]) => name === 'class' || knownValue(variants.get(name), value as string)
        )
      )
      .map((compound) => Object.assign(compound, { class: slotClasses(compound.class) }))
  }
  if (override.defaultVariants) {
    kept.defaultVariants = Object.fromEntries(
      Object.entries(override.defaultVariants).filter(([name, value]) =>
        knownValue(variants.get(name), value)
      )
    )
  }
  return kept
}

/**
 * How a theme restyles the shared components, in the shape of their own theme files, as Nuxt UI's
 * `app.config` does. Components, slots, variants, and values the app does not have are dropped.
 */
export const themeComponentsSchema = v.pipe(
  v.record(v.string(), componentOverrideSchema),
  v.transform((components): ThemeOverrides => {
    const kept: Record<string, ComponentOverride> = {}
    for (const [name, override] of Object.entries(components)) {
      if (!Object.hasOwn(THEMED_COMPONENTS, name)) continue
      kept[name] = keepKnown(THEMED_COMPONENTS[name as keyof typeof THEMED_COMPONENTS], override)
    }
    return kept
  })
)

/** A font family a theme sets for the interface, by name; nothing that could close the CSS value. */
const themeFontSchema = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(1),
  v.maxLength(100),
  v.regex(/^[\p{L}\p{N} ._-]+$/u)
)

/** A theme a person made or imported, as settings store it. */
export const themeDefinitionSchema = v.object({
  id: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(THEME_NAME_MAX_LENGTH)),
  appearance: v.picklist(['dark', 'light']),
  colors: v.optional(themeSeedsSchema),
  tokens: v.optional(v.record(v.picklist(ROLES), themeColorSchema)),
  radius: v.optional(v.pipe(v.number(), v.minValue(0), v.maxValue(3))),
  font: v.optional(themeFontSchema),
  components: v.optional(themeComponentsSchema)
})

/** The person's own themes, each read on its own, so one that no longer reads drops alone. */
export const customThemesSchema = v.pipe(
  v.array(v.unknown()),
  v.transform((themes) =>
    themes.flatMap((theme) => {
      const parsed = v.safeParse(themeDefinitionSchema, theme)
      return parsed.success ? [parsed.output] : []
    })
  )
)

/** What an exported theme file holds: a theme without its id, which importing gives anew. */
export const themeFileSchema = v.object({
  type: v.literal('open-pencil-theme'),
  version: v.literal(1),
  theme: v.omit(themeDefinitionSchema, ['id'])
})
