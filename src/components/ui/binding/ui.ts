import type { MaybeRefOrGetter } from 'vue'

import type { BindingState } from '@open-pencil/vue/controls/binding-provider'

import { defineComponentUI, type SlotClasses } from '@/components/ui/theming'
import type { ComponentUI } from '@/components/ui/types'
import theme from '@/theme/binding/field'
import type { BindingFieldTheme } from '@/theme/binding/field'

export type BindingFieldUI = ComponentUI<BindingFieldTheme>

export interface BindingFieldUIOptions {
  state?: BindingState
  open?: boolean
  disabled?: boolean
  derived?: boolean
}

const useThemedBindingField = defineComponentUI('bindingField', theme)

export function useBindingFieldUI(
  options?: MaybeRefOrGetter<BindingFieldUIOptions | undefined>,
  ui?: MaybeRefOrGetter<SlotClasses<BindingFieldTheme> | undefined>
) {
  return useThemedBindingField({ variants: options, ui }).classes
}
