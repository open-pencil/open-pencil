import { focusStyles } from '@open-pencil/theme'

/**
 * The home tab's location picker in a narrow window, in place of the sidebar, as the title of the
 * header; touch-sized only when the pointer is a finger.
 */
export default {
  slots: {
    trigger: [
      'flex h-8 max-w-full min-w-0 items-center gap-1.5 rounded-md px-1.5 text-start text-sm font-semibold text-surface pointer-coarse:h-10 pointer-coarse:text-base hover:bg-hover',
      focusStyles.ring
    ],
    icon: 'size-3.5 shrink-0 text-muted pointer-coarse:size-4',
    label: 'min-w-0 truncate',
    chevron: 'size-3.5 shrink-0 text-muted pointer-coarse:size-4',
    content: 'w-64 max-w-[calc(100vw-2rem)]',
    itemLabel: 'min-w-0 flex-1 truncate',
    count: 'shrink-0 text-2xs text-muted tabular-nums',
    check: 'size-3.5 shrink-0 text-surface',
    attention: 'size-3.5 shrink-0 text-warning'
  }
} as const
