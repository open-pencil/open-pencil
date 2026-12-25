import { tooltipSurface } from './surface'

export default {
  slots: {
    // Long text wraps rather than running across the window.
    content: ['z-50 max-w-80 px-2 py-1 text-2xs break-words', tooltipSurface]
  }
} as const
