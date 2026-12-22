import { motionStyles } from '@/theme/motion/styles'

import { floatingSurface } from './surface'

/** A popover's surface, with slots for a header, body, and footer laid out by its content. */
export default {
  slots: {
    content: ['z-[100]', floatingSurface, motionStyles.floating],
    header: '',
    body: '',
    footer: ''
  }
} as const
