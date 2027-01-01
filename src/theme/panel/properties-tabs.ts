import { focusStyles } from '@open-pencil/theme'

/**
 * Tabs across the top of the right panel. Tabs with icons show their labels together once the row
 * has room for all of them and the zoom in every language, the widest being Arabic at about 23rem;
 * labels stay available to screen readers. A panel narrower than 14rem closes the row up, and then
 * shortens its text tab, so the zoom stays whole. The row clips horizontally rather than scrolls,
 * so focusing a control never shifts the panel.
 */
export default {
  slots: {
    root: '@container/tabs flex min-h-0 flex-1 flex-col',
    list: 'flex h-10 shrink-0 items-center overflow-x-clip border-b border-border px-1 @[14rem]/tabs:gap-0.5 @[14rem]/tabs:px-2',
    trigger: [
      'relative flex shrink-0 items-center gap-1 rounded px-1 py-1 @[14rem]/tabs:px-1.5 text-2xs text-muted hover:text-surface data-[state=active]:font-semibold data-[state=active]:text-surface after:absolute after:inset-x-1 @[14rem]/tabs:after:inset-x-1.5 after:-bottom-2.25 after:h-0.5 after:rounded-full after:bg-transparent data-[state=active]:after:bg-accent',
      focusStyles.ring
    ],
    icon: 'size-3 shrink-0 data-[severity=error]:text-error data-[severity=warning]:text-warning',
    label: 'sr-only @[25rem]/tabs:not-sr-only'
  }
} as const
