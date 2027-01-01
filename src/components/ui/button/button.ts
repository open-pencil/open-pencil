import { tv } from 'tailwind-variants'

import { buttonTheme } from '@open-pencil/theme'

const appButton = tv(buttonTheme)

export type AppButtonColor = 'neutral' | 'primary' | 'error'
export type AppButtonVariant = 'solid' | 'outline' | 'soft' | 'subtle' | 'ghost' | 'link'
export type AppButtonSize = 'xs' | 'sm' | 'md' | 'lg'
export type AppButtonShape = 'square' | 'rounded' | 'pill'

export function useAppButtonUI(options?: {
  color?: AppButtonColor
  variant?: AppButtonVariant
  size?: AppButtonSize
  shape?: AppButtonShape
  ui?: { base?: string; icon?: string }
}) {
  const styles = appButton(options)
  return {
    base: styles.base({ class: options?.ui?.base }),
    icon: styles.icon({ class: options?.ui?.icon })
  }
}
