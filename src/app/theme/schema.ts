import * as v from 'valibot'

import { THEME_COLOR_TOKENS, type ThemeColorRole } from '@open-pencil/theme'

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

/** A theme a person made or imported, as settings store it. */
export const themeDefinitionSchema = v.object({
  id: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(THEME_NAME_MAX_LENGTH)),
  appearance: v.picklist(['dark', 'light']),
  colors: v.optional(themeSeedsSchema),
  tokens: v.optional(v.record(v.picklist(ROLES), themeColorSchema)),
  radius: v.optional(v.pipe(v.number(), v.minValue(0), v.maxValue(3)))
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
