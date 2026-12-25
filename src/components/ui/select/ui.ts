import { defineComponentUI } from '@/components/ui/theming'
import appSelectTheme from '@/theme/select/app'
import comboboxTheme from '@/theme/select/combobox'
import pickerTheme from '@/theme/select/picker'
import segmentedControlTheme from '@/theme/select/segmented-control'

export const useAppSelectUI = defineComponentUI('select', appSelectTheme)
export const useComboboxUI = defineComponentUI('combobox', comboboxTheme)
export const usePickerUI = defineComponentUI('picker', pickerTheme)
export const useSegmentedControlUI = defineComponentUI('segmentedControl', segmentedControlTheme)
