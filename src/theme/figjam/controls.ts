import iconOptionTheme from '../select/icon-option'

const figJamControlsTheme = {
  slots: {
    ...iconOptionTheme.slots,
    root: 'grid gap-3',
    header: 'mb-1 flex items-center justify-between',
    label: 'text-2xs text-muted'
  }
}

export type FigJamControlsTheme = typeof figJamControlsTheme
export default figJamControlsTheme
