import { defineComponentUI } from '@/components/ui/theming'
import type { ComponentUI } from '@/components/ui/types'
import type { ControlSize } from '@/theme/control'
import inputGroupTheme from '@/theme/input/group'

export const useInputGroupUI = defineComponentUI('inputGroup', inputGroupTheme)

export interface InputGroupProps {
  size?: ControlSize
  disabled?: boolean
  ui?: ComponentUI<typeof inputGroupTheme>
}
