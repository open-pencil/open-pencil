import { focusStyles } from '@open-pencil/theme'

import { motionStyles } from '@/theme/motion/styles'
import { floatingSurface } from '@/theme/overlay/surface'

/** The toolbar's avatar stack controls: your menu, collaborators to follow, and everyone. */
export default {
  slots: {
    trigger: ['relative shrink-0 rounded-full', focusStyles.ring],
    chevron: 'size-2',
    /** On your avatar while you are in a room. */
    live: 'absolute -top-0.5 -inset-e-0.5 size-2 rounded-full border border-panel bg-success-fill',
    overflow: [
      'relative flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-2 border-panel bg-hover text-4xs font-semibold text-surface',
      focusStyles.ring
    ],
    card: ['z-50 w-60 p-2', floatingSurface, motionStyles.floating],
    leave: 'mt-2 w-full'
  }
} as const
