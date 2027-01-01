import { omit } from 'es-toolkit/object'
import { normalizeClass } from 'vue'

import type { ThemeOverrides } from '@/components/ui/theming'
import { THEMED_COMPONENTS, type ThemedComponent } from '@/components/ui/theming/components'
import type { ComponentTheme } from '@/components/ui/theming/types'

/** One slot a theme can give classes, with the classes the component's own theme gives it. */
export interface SlotField {
  slot: string
  defaults: string
}

/** One value of a variant, and the slots it styles in the component's own theme. */
export interface VariantValueField {
  value: string
  slots: SlotField[]
}

export interface VariantField {
  name: string
  values: VariantValueField[]
  /** The value the component's own theme uses when an instance chooses none. */
  defaultValue: string | undefined
}

/** What the editor offers for a component: its slots, and its variants with what each value styles. */
export interface ComponentFields {
  /** Whether the theme has named slots, or only `base`, whose variants take plain classes. */
  slotted: boolean
  slots: SlotField[]
  variants: VariantField[]
}

/** A variant's value as its theme keys it: a string, or a boolean as `true` or `false`. */
function variantValue(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  return typeof value === 'boolean' ? String(value) : undefined
}

export function componentFields(name: ThemedComponent): ComponentFields {
  const theme: ComponentTheme = THEMED_COMPONENTS[name]
  const slotted = theme.slots !== undefined
  const slots = slotted
    ? Object.entries(theme.slots ?? {}).map(([slot, value]) => ({
        slot,
        defaults: normalizeClass(value)
      }))
    : [{ slot: 'base', defaults: normalizeClass(theme.base) }]
  const variants = Object.entries(theme.variants ?? {}).map(([variant, values]) => ({
    name: variant,
    defaultValue: variantValue(theme.defaultVariants?.[variant]),
    values: Object.entries(values).map(([value, styles]) => ({
      value,
      slots:
        slotted && typeof styles === 'object' && styles !== null && !Array.isArray(styles)
          ? Object.entries(styles).map(([slot, style]) => ({
              slot,
              defaults: normalizeClass(style)
            }))
          : [{ slot: 'base', defaults: normalizeClass(styles) }]
    }))
  }))
  return { slotted, slots, variants }
}

type Override = NonNullable<ThemeOverrides[ThemedComponent]>
type Loose = Record<string, unknown>

/** Drops what an override no longer sets, so a theme file holds only what changes. */
function pruned<T extends Loose>(value: T): T | undefined {
  const kept = Object.entries(value).filter(([, entry]) => {
    if (entry === undefined || entry === '') return false
    if (typeof entry === 'object' && entry !== null && !Array.isArray(entry)) {
      return Object.keys(entry).length > 0
    }
    return true
  })
  return kept.length > 0 ? (Object.fromEntries(kept) as T) : undefined
}

function withOverride(
  components: ThemeOverrides,
  name: ThemedComponent,
  change: (override: Loose) => Loose
): ThemeOverrides {
  // Each change copies the levels it writes; the rest stays shared, and may be reactive, which
  // `structuredClone` would refuse.
  const next = pruned(change({ ...(components[name] as Loose | undefined) }))
  const rest = omit(components, [name])
  return next ? { ...rest, [name]: next as Override } : rest
}

/** The classes a theme gives a slot, or an empty string. */
export function slotClasses(
  components: ThemeOverrides,
  name: ThemedComponent,
  slot: string
): string {
  const slots = (components[name] as Loose | undefined)?.slots as Record<string, string> | undefined
  return slots?.[slot] ?? ''
}

export function setSlotClasses(
  components: ThemeOverrides,
  name: ThemedComponent,
  slot: string,
  value: string
): ThemeOverrides {
  return withOverride(components, name, (override) => {
    const slots = { ...(override.slots as Loose | undefined), [slot]: value.trim() }
    return { ...override, slots: pruned(slots) }
  })
}

/** The classes a theme gives a variant's value, for one slot or for the whole of a slotless component. */
export function variantClasses(
  components: ThemeOverrides,
  name: ThemedComponent,
  variant: string,
  value: string,
  slot: string
): string {
  const values = ((components[name] as Loose | undefined)?.variants as Loose | undefined)?.[
    variant
  ] as Loose | undefined
  const styles = values?.[value]
  if (typeof styles === 'string') return slot === 'base' ? styles : ''
  return (styles as Record<string, string> | undefined)?.[slot] ?? ''
}

export function setVariantClasses(
  components: ThemeOverrides,
  name: ThemedComponent,
  variant: string,
  value: string,
  slot: string,
  classes: string,
  slotted: boolean
): ThemeOverrides {
  return withOverride(components, name, (override) => {
    const variants = { ...(override.variants as Loose | undefined) }
    const values = { ...(variants[variant] as Loose | undefined) }
    const trimmed = classes.trim()
    if (slotted) {
      const current = values[value]
      const styles =
        typeof current === 'object' && current !== null ? { ...(current as Loose) } : {}
      styles[slot] = trimmed
      values[value] = pruned(styles)
    } else {
      values[value] = trimmed
    }
    variants[variant] = pruned(values)
    return { ...override, variants: pruned(variants) }
  })
}

/** The default a theme picks for a variant, if it picks one. */
export function themedDefault(
  components: ThemeOverrides,
  name: ThemedComponent,
  variant: string
): string | undefined {
  const defaults = (components[name] as Loose | undefined)?.defaultVariants as Loose | undefined
  return variantValue(defaults?.[variant])
}

/** Sets the default a theme picks for a variant; `undefined` leaves it to the component. */
export function setThemedDefault(
  components: ThemeOverrides,
  name: ThemedComponent,
  variant: string,
  value: string | undefined
): ThemeOverrides {
  return withOverride(components, name, (override) => {
    // A boolean variant's values are the keys `true` and `false`; the theme file holds booleans.
    const booleans: Record<string, boolean> = { true: true, false: false }
    const parsed = value === undefined ? undefined : (booleans[value] ?? value)
    const defaults = { ...(override.defaultVariants as Loose | undefined), [variant]: parsed }
    return { ...override, defaultVariants: pruned(defaults) }
  })
}

/** Whether a theme changes anything about a component. */
export function isOverridden(components: ThemeOverrides, name: ThemedComponent): boolean {
  return components[name] !== undefined
}
