import { defineComponentUI } from '@/components/ui/theming'
import type { ComponentUI } from '@/components/ui/types'
import copyFieldTheme from '@/theme/input/copy-field'

export const useCopyFieldUI = defineComponentUI('copyField', copyFieldTheme)

export type CopyFieldLook = keyof typeof copyFieldTheme.variants.look
export type CopyFieldUI = ComponentUI<typeof copyFieldTheme>
