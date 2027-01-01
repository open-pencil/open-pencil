import type { ClassValue } from 'tailwind-variants'

/** A component's theme file: one `base`, or a class list for each slot, and its variants. */
export interface ComponentTheme {
  base?: ClassValue
  slots?: Record<string, ClassValue>
  variants?: Record<string, Record<string, unknown>>
  compoundVariants?: readonly unknown[]
  defaultVariants?: Record<string, unknown>
}

/** The parts of a component its theme styles; a theme without slots has the one part, `base`. */
export type ThemeSlot<Theme extends ComponentTheme> = Theme extends {
  slots: infer Slots extends Record<string, unknown>
}
  ? keyof Slots & string
  : 'base'

type VariantValue<Value> = Value extends 'true' | 'false' ? boolean : Value

type ThemeVariantMap<Theme extends ComponentTheme> = Theme extends {
  variants: infer Variants extends Record<string, Record<string, unknown>>
}
  ? Variants
  : Record<never, Record<string, unknown>>

/** The variant values a component takes, by variant. */
export type ThemeVariants<Theme extends ComponentTheme> = {
  [Variant in keyof ThemeVariantMap<Theme>]?: VariantValue<keyof ThemeVariantMap<Theme>[Variant]>
}

/** Classes for some of a component's slots. */
export type SlotClasses<Theme extends ComponentTheme> = Partial<
  Record<ThemeSlot<Theme>, ClassValue>
>

type VariantClasses<Theme extends ComponentTheme> = Theme extends { slots: Record<string, unknown> }
  ? SlotClasses<Theme>
  : ClassValue

/**
 * What a theme changes about one component, in the shape of the component's own theme file.
 * Classes merge over the component's, so `rounded-full` replaces its `rounded-md`.
 * As in the theme file, variants apply over slots: a class a variant sets is overridden there.
 */
export interface ComponentThemeOverride<Theme extends ComponentTheme> {
  slots?: SlotClasses<Theme>
  variants?: {
    [Variant in keyof ThemeVariantMap<Theme>]?: {
      [Value in keyof ThemeVariantMap<Theme>[Variant]]?: VariantClasses<Theme>
    }
  }
  compoundVariants?: (ThemeVariants<Theme> & { class: VariantClasses<Theme> })[]
  defaultVariants?: ThemeVariants<Theme>
}
