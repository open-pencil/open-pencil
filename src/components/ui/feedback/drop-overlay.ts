import { defineComponentUI } from '@/components/ui/theming'
import type { ComponentUI } from '@/components/ui/types'
import theme from '@/theme/feedback/drop-overlay'

export const useDropOverlayUI = defineComponentUI('dropOverlay', theme)

export interface DropOverlayProps {
  /** Whether files are being dragged over the surface. */
  visible: boolean
  /** What dropping does, or why it cannot; the outline alone when omitted. */
  label?: string
  shape?: keyof typeof theme.variants.shape
  /** Whether the surface takes the drop; a refused drop shows muted. */
  accepts?: boolean
  ui?: ComponentUI<typeof theme>
}
