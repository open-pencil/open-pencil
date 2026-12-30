import { inputTheme } from '@open-pencil/theme'

import { defineComponentUI } from '@/components/ui/theming'

/** The editor's own defaults: a field a step taller than the shared theme's. */
export const useInputUI = defineComponentUI('input', {
  ...inputTheme,
  defaultVariants: { ...inputTheme.defaultVariants, size: 'sm', density: 'compact' }
})
