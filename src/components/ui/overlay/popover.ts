import type { MaybeRefOrGetter } from 'vue'

import { defineComponentUI } from '@/components/ui/theming'
import type { ComponentUI } from '@/components/ui/types'
import popoverTheme from '@/theme/overlay/popover'

const useThemedPopover = defineComponentUI('popover', popoverTheme)

export type PopoverUI = ComponentUI<typeof popoverTheme>

export function usePopoverUI(ui?: MaybeRefOrGetter<PopoverUI | undefined>) {
  return useThemedPopover({ ui }).classes
}
