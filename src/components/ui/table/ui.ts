import type { MaybeRefOrGetter } from 'vue'

import { defineComponentUI, type SlotClasses } from '@/components/ui/theming'
import type { ComponentUI } from '@/components/ui/types'
import tableTheme from '@/theme/table/index'

const useThemed = defineComponentUI('table', tableTheme)

export type TableUI = ComponentUI<typeof tableTheme>

export function useTableUI(ui?: MaybeRefOrGetter<SlotClasses<typeof tableTheme> | undefined>) {
  return useThemed({ ui }).classes
}
