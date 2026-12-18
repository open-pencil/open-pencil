import { focusStyles } from '@open-pencil/theme'

/**
 * A panel slider as Figma draws one: a thin rounded track that reaches half a thumb past each end,
 * a filled range, an optional mark on the track, and a white thumb with an accent dot once the
 * value moves off its rest. Fill picker adjustments and corner smoothing use it.
 */
const sliderTheme = {
  slots: {
    root: 'relative mx-1.75 flex h-3.5 flex-1 touch-none items-center select-none',
    track: 'absolute inset-y-0 -inset-x-1.75 rounded-full border border-border bg-panel-secondary',
    range: 'absolute inset-y-0 rounded-full bg-accent',
    mark: 'absolute top-1/2 size-1 -translate-1/2 rounded-full bg-white',
    thumb: [
      'relative block size-3.5 rounded-full bg-white shadow-sm after:absolute after:inset-1 after:rounded-full',
      focusStyles.ringStrong
    ]
  },
  variants: {
    adjusted: {
      true: { thumb: 'after:bg-accent' },
      false: {}
    }
  },
  defaultVariants: {
    adjusted: false
  }
}

export type SliderTheme = typeof sliderTheme
export default sliderTheme
