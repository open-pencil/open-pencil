import type { MaybeRefOrGetter } from 'vue'

import { defineComponentUI, type SlotClasses } from '@/components/ui/theming'
import type { ComponentUI } from '@/components/ui/types'
import tabsTheme from '@/theme/tabs/index'

const useThemed = defineComponentUI('tabs', tabsTheme)

export type TabsUI = ComponentUI<typeof tabsTheme>

export function useTabsUI(ui?: MaybeRefOrGetter<SlotClasses<typeof tabsTheme> | undefined>) {
  return useThemed({ ui }).classes
}
