import type { MaybeRefOrGetter } from 'vue'

import { defineComponentUI, type SlotClasses, type ThemeVariants } from '@/components/ui/theming'
import type { ComponentUI } from '@/components/ui/types'
import theme from '@/theme/select/select'

export interface AppSelectOption<TValue extends string | number> {
  value: TValue
  label: string
  disabled?: boolean
}

export interface AppSelectGroup<TValue extends string | number> {
  /** Heading above the group; groups without one are only set apart by a separator. */
  label?: string
  options: AppSelectOption<TValue>[]
}

const useThemedSelect = defineComponentUI('selectParts', theme)

export type SelectPlacement = keyof typeof theme.variants.placement
export type SelectVariants = ThemeVariants<typeof theme>
export type SelectUI = ComponentUI<typeof theme>

/** The classes of a select's parts: its trigger, the list it opens, and the list's items. */
export function useSelectPartsUI(
  ui?: MaybeRefOrGetter<SlotClasses<typeof theme> | undefined>,
  variants?: MaybeRefOrGetter<SelectVariants | undefined>
) {
  return useThemedSelect({ ui, variants }).classes
}
