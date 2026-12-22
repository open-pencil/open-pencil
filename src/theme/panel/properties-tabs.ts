import { focusStyles } from '@open-pencil/theme'

/**
 * Tabs across the top of the right panel. Tabs with icons show their labels together once the row
 * has room for all of them and the zoom in every language, the widest being Arabic at about 23rem;
 * labels stay available to screen readers. The row clips horizontally rather than scrolls, so
 * focusing a control never shifts the panel.
 */
export default {
  slots: {
    list: '@container/tabs flex h-10 shrink-0 items-center gap-0.5 overflow-x-clip border-b border-border px-2',
    trigger: [
      'relative flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-2xs text-muted hover:text-surface data-[state=active]:font-semibold data-[state=active]:text-surface after:absolute after:inset-x-1.5 after:-bottom-2.25 after:h-0.5 after:rounded-full after:bg-transparent data-[state=active]:after:bg-accent',
      focusStyles.ring
    ],
    icon: 'size-3 shrink-0 data-[severity=error]:text-error data-[severity=warning]:text-warning',
    label: 'sr-only @sm/tabs:not-sr-only'
  }
} as const
