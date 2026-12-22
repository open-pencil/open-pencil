import { focusStyles } from '@open-pencil/theme'

/** A color a theme picks: its swatch and hex, which open a color picker. */
export default {
  slots: {
    root: 'flex min-w-0 flex-col gap-1.5',
    label: 'text-2xs text-muted',
    trigger: [
      'flex h-7 w-full min-w-0 cursor-pointer items-center gap-2 rounded-md border border-border bg-input px-2 text-xs text-surface hover:border-muted/60',
      focusStyles.ring
    ],
    swatch: 'size-4 shrink-0 rounded-sm border border-black/15',
    value: 'min-w-0 truncate font-mono text-2xs uppercase',
    modified: 'ms-auto size-1.5 shrink-0 rounded-full bg-accent'
  },
  variants: {
    compact: {
      true: { root: 'flex-row items-center gap-2', label: 'w-28 shrink-0 truncate font-mono' }
    }
  }
} as const
