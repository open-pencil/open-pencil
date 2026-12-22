import { toReactive } from '@vueuse/core'
import { mapValues, omitBy } from 'es-toolkit/object'
import { tv, type ClassValue } from 'tailwind-variants'
import { computed, inject, toValue, type ComputedRef, type MaybeRefOrGetter } from 'vue'

import type { ThemedComponent, ThemedComponents } from './components'
import { COMPONENT_THEME_KEY, type StyledComponent } from './context'
import type { ComponentTheme, SlotClasses, ThemeSlot, ThemeVariants } from './types'

/** A component's theme, whose default variants its wrapper may choose again. */
type WithDefaults<Theme extends ComponentTheme> = Omit<Theme, 'defaultVariants'> & {
  defaultVariants?: ThemeVariants<Theme>
}

export interface ComponentUIOptions<Theme extends ComponentTheme> {
  /** The instance's variants. One left undefined takes the theme's default. */
  variants?: MaybeRefOrGetter<ThemeVariants<Theme> | undefined>
  /** The instance's own classes, which win over every theme's. */
  ui?: MaybeRefOrGetter<SlotClasses<Theme> | undefined>
  /**
   * Defaults of this kind of component over its theme's, which an `AppTheme` default still
   * replaces: an alert dialog is small where other dialogs are not, unless a theme says otherwise.
   */
  fallbackVariants?: ThemeVariants<Theme>
}

export interface ComponentUIResult<Theme extends ComponentTheme> {
  /** The classes of each slot. */
  styles: ComputedRef<Record<ThemeSlot<Theme>, string>>
  /** The same classes as a reactive object, for a family's parts to read without `.value`. */
  classes: Record<ThemeSlot<Theme>, string>
  /** The variants in effect, themed defaults included, for what the component decides in script. */
  variants: ComputedRef<ThemeVariants<Theme>>
}

/**
 * The composable a themed component styles itself with: its own theme, then the overrides of the
 * `AppTheme`s around it, outermost first, then the instance's classes. Call it in `setup`.
 */
export function defineComponentUI<Name extends ThemedComponent>(
  name: Name,
  theme: WithDefaults<ThemedComponents[Name]>
) {
  type Theme = ThemedComponents[Name]
  // The registry types what callers see; here every theme is the same plain shape.
  const own: StyledComponent = tv(theme as object)

  return function useComponentUI(
    options: ComponentUIOptions<Theme> = {}
  ): ComponentUIResult<Theme> {
    const context = inject(COMPONENT_THEME_KEY, null)
    const component = computed(() => context?.value.component(name, own) ?? own)
    /** The instance's variants, then the fallback where no theme around changed the default. */
    const chosen = computed(() => {
      const instance: Record<string, unknown> = toValue(options.variants) ?? {}
      const given = omitBy(instance, (value) => value === undefined)
      const themed = component.value.defaultVariants ?? {}
      const fallback = omitBy(
        options.fallbackVariants ?? {},
        (_, key) => key in given || themed[key] !== own.defaultVariants?.[key]
      )
      return { ...fallback, ...given }
    })
    const styles = computed(() => {
      const variants = chosen.value
      const classes: Record<string, ClassValue> = toValue(options.ui) ?? {}
      const slots = component.value(variants)
      if (typeof slots === 'string') {
        return { base: component.value({ ...variants, class: classes.base }) }
      }
      return mapValues(slots, (slot, key) => slot({ class: classes[key] }))
    })
    const variants = computed(() => ({ ...component.value.defaultVariants, ...chosen.value }))
    return { styles, classes: toReactive(styles), variants } as ComponentUIResult<Theme>
  }
}
