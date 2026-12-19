import type { buttonTheme, inputTheme } from '@open-pencil/theme'

import type iconButtonTheme from '@/theme/button/icon-button'
import type dialogTheme from '@/theme/dialog/index'
import type copyFieldTheme from '@/theme/input/copy-field'
import type formFieldTheme from '@/theme/input/form-field'
import type inputGroupTheme from '@/theme/input/group'
import type textareaTheme from '@/theme/input/textarea'

import type { ComponentThemeOverride } from './types'

/**
 * The components a theme can restyle, by the name it uses for them: the shared families under
 * `src/components/ui`. Slot and variant names here are what themes are written against, so a
 * feature's own theme stays out and can change freely.
 */
export interface ThemedComponents {
  button: typeof buttonTheme
  iconButton: typeof iconButtonTheme
  input: typeof inputTheme
  textarea: typeof textareaTheme
  inputGroup: typeof inputGroupTheme
  formField: typeof formFieldTheme
  copyField: typeof copyFieldTheme
  dialog: typeof dialogTheme
}

export type ThemedComponent = keyof ThemedComponents

export type ThemeOverrides = {
  [Name in ThemedComponent]?: ComponentThemeOverride<ThemedComponents[Name]>
}
