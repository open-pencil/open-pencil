import { buttonTheme } from '@open-pencil/theme'

import { defineComponentUI } from '@/components/ui/theming'

export const useButtonUI = defineComponentUI('button', buttonTheme)

export type AppButtonColor = keyof typeof buttonTheme.variants.color
export type AppButtonVariant = keyof typeof buttonTheme.variants.variant
export type AppButtonSize = keyof typeof buttonTheme.variants.size
export type AppButtonShape = keyof typeof buttonTheme.variants.shape
