import { tv, type VariantProps } from 'tailwind-variants'

import { alertTheme } from '@open-pencil/theme'

import type { ComponentUI } from '@/components/ui/types'

export const alert = tv(alertTheme)
export type AlertUI = ComponentUI<typeof alertTheme>
export interface AlertProps {
  heading: string
  description?: string
  tone?: VariantProps<typeof alert>['tone']
  announce?: 'whole' | 'heading'
  actionsPlacement?: 'end' | 'heading'
  ui?: AlertUI
}
