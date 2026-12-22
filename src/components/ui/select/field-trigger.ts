import type { MaybeRefOrGetter } from 'vue'

import { defineComponentUI, type SlotClasses, type ThemeVariants } from '@/components/ui/theming'
import type { ComponentUI } from '@/components/ui/types'
import theme from '@/theme/select/field-trigger'

const useThemedTrigger = defineComponentUI('selectFieldTrigger', theme)

export type SelectFieldTriggerUI = ComponentUI<typeof theme>

/** Classes for a field's menu button whose menu is not a select, such as a dropdown of presets. */
export function useSelectFieldTriggerUI(
  variants?: MaybeRefOrGetter<ThemeVariants<typeof theme> | undefined>,
  ui?: MaybeRefOrGetter<SlotClasses<typeof theme> | undefined>
) {
  return useThemedTrigger({ ui, variants }).classes
}
