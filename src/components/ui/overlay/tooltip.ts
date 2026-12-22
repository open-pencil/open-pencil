import { createGlobalState } from '@vueuse/core'
import { shallowRef, type MaybeRefOrGetter } from 'vue'

import { defineComponentUI } from '@/components/ui/theming'
import type { ComponentUI } from '@/components/ui/types'
import tooltipTheme from '@/theme/overlay/tooltip'

const useThemedTooltip = defineComponentUI('tooltip', tooltipTheme)

export type TooltipUI = ComponentUI<typeof tooltipTheme>

export function useTooltipUI(ui?: MaybeRefOrGetter<TooltipUI | undefined>) {
  return useThemedTooltip({ ui }).classes
}

/** After one tooltip closes, the next opens at once for this long, as the pointer moves along a row. */
export const TOOLTIP_SKIP_DELAY_MS = 300

/** When a tooltip last closed because the pointer or focus moved on, shared by every tooltip. */
export const useTooltipWarmth = createGlobalState(() => shallowRef(Number.NEGATIVE_INFINITY))
