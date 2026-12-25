import { tv, type ClassValue } from 'tailwind-variants'
import { computed, inject, provide, type ComputedRef, type InjectionKey } from 'vue'

import type { ThemedComponent, ThemeOverrides } from './components'
import type { ComponentTheme, ComponentThemeOverride } from './types'

/** A theme wrapped by `tv`: classes for a component of one part, or a function for each slot. */
export interface StyledComponent {
  (
    options?: Record<string, unknown>
  ): string | Record<string, (options?: { class?: ClassValue }) => string>
  defaultVariants?: Record<string, unknown>
}

export interface ComponentThemeLayer {
  /** A component's styles with every override around it, built once for each component. */
  component: (name: ThemedComponent, own: StyledComponent) => StyledComponent
  /** The variants whose default this layer or one further out sets for a component. */
  themedDefaults: (name: ThemedComponent) => ReadonlySet<string>
}

export const COMPONENT_THEME_KEY: InjectionKey<ComputedRef<ComponentThemeLayer>> =
  Symbol('component theme')

/**
 * Lays an override over a component. A theme of one part keeps its classes in `base`, not in a
 * slot: `tv` would drop them if the override named a slot.
 */
function extend(
  inherited: StyledComponent,
  { slots, ...override }: ComponentThemeOverride<ComponentTheme>
): StyledComponent {
  const onePart = typeof inherited() === 'string'
  return tv({
    extend: inherited,
    ...override,
    ...(onePart ? { base: slots?.base } : { slots })
  } as object)
}

function createLayer(
  overrides: ThemeOverrides,
  parent: ComponentThemeLayer | undefined
): ComponentThemeLayer {
  const built = new Map<ThemedComponent, StyledComponent>()
  return {
    component(name, own) {
      const ready = built.get(name)
      if (ready) return ready
      const inherited = parent?.component(name, own) ?? own
      const override = overrides[name]
      const component = override ? extend(inherited, override) : inherited
      built.set(name, component)
      return component
    },
    themedDefaults(name) {
      const inherited = parent?.themedDefaults(name) ?? new Set<string>()
      const own = Object.keys(overrides[name]?.defaultVariants ?? {})
      return own.length === 0 ? inherited : new Set([...inherited, ...own])
    }
  }
}

/** Applies overrides to the themed components below, over those of any theme further out. */
export function provideComponentTheme(overrides: () => ThemeOverrides): void {
  const parent = inject(COMPONENT_THEME_KEY, null)
  provide(
    COMPONENT_THEME_KEY,
    computed(() => createLayer(overrides(), parent?.value))
  )
}
