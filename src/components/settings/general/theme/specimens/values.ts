import type { ComponentTheme } from '@/components/ui/theming/types'

/** The values a component's own theme gives a variant, so a specimen shows new ones unasked. */
export function variantValues<Value extends string>(
  theme: ComponentTheme,
  variant: string
): Value[] {
  return Object.keys(theme.variants?.[variant] ?? {}) as Value[]
}
