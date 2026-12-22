import { focusStyles } from '@open-pencil/theme'

/** The themes of one appearance in Settings › Appearance: a card for each, and one to add a theme. */
export default {
  slots: {
    root: 'flex flex-wrap gap-3',
    card: 'group relative flex flex-col gap-1.5',
    // The chosen card's ring is in the text color, turning the focus color while focused.
    option: [
      'cursor-pointer rounded-lg p-0 ring-offset-2 ring-offset-panel transition-shadow data-[state=checked]:ring-2 data-[state=checked]:not-focus-visible:ring-surface',
      focusStyles.ringStrong
    ],
    footer: 'flex h-5 items-center gap-1',
    name: 'min-w-0 flex-1 truncate text-xs text-surface',
    actions:
      'size-5 shrink-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100',
    add: [
      'flex h-24 w-40 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border text-xs text-muted transition-colors hover:border-muted hover:text-surface aria-expanded:text-surface',
      focusStyles.ring
    ],
    addIcon: 'size-4'
  }
} as const
