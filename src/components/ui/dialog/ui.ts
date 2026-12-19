import { defineComponentUI, type ThemeVariants } from '@/components/ui/theming'
import type { ComponentUI } from '@/components/ui/types'
import dialogTheme from '@/theme/dialog/index'

const useThemedDialog = defineComponentUI('dialog', dialogTheme)

export type DialogVariants = ThemeVariants<typeof dialogTheme>

export type DialogUI = ComponentUI<typeof dialogTheme>

/** The classes of a dialog's parts; each part takes the `ui` and variants it was given. */
export function useDialogUI(ui?: () => DialogUI | undefined, variants?: () => DialogVariants) {
  const { styles } = useThemedDialog({
    variants,
    // Callers may restyle the footer but not move its actions: justify-end comes last, so it
    // wins over any justify class they pass. A separate action goes in the footer's start slot.
    ui: () => ({ ...ui?.(), footer: [ui?.()?.footer, 'justify-end'] })
  })
  return styles
}
