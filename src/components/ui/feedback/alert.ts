import { alertTheme } from '@open-pencil/theme'

import { defineComponentUI } from '@/components/ui/theming'
import type { ComponentUI } from '@/components/ui/types'

export const useAlertUI = defineComponentUI('alert', alertTheme)
export type AlertUI = ComponentUI<typeof alertTheme>
export interface AlertProps {
  heading: string
  description?: string
  tone?: keyof typeof alertTheme.variants.tone
  announce?: 'whole' | 'heading'
  actionsPlacement?: 'end' | 'heading'
  ui?: AlertUI
}
