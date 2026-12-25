import { defineComponentUI } from '@/components/ui/theming'
import checkboxCardTheme from '@/theme/toggle/checkbox-card'
import switchTheme from '@/theme/toggle/switch'

export const useSwitchUI = defineComponentUI('switch', switchTheme)
export const useCheckboxCardUI = defineComponentUI('checkboxCard', checkboxCardTheme)
