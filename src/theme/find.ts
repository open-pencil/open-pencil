import { focusStyles } from '@open-pencil/theme'

/** The Find panel, in the Lint panel's toolbar and row sizes. */
export const findPanelTheme = {
  slots: {
    root: 'flex min-h-0 flex-1 flex-col',
    toolbar: 'flex shrink-0 flex-col gap-2 border-b border-border px-3 py-2',
    toolbarRow: 'flex min-w-0 items-center gap-1',
    replaceActions: 'flex items-center justify-end gap-1.5',
    status: 'min-w-0 flex-1 truncate text-2xs text-muted tabular-nums',
    menuIndicator: 'absolute inset-s-2',
    list: 'min-h-0 flex-1 overflow-x-hidden overflow-y-auto py-1',
    page: 'flex h-7 items-end truncate px-3 pb-1 text-2xs font-semibold text-muted',
    row: [
      'flex h-7 w-full cursor-default items-center gap-2 px-3 text-start text-2xs text-muted hover:bg-hover aria-[current]:bg-panel-selected-muted',
      focusStyles.ring
    ],
    rowIcon: 'size-3 shrink-0',
    rowText: 'min-w-0 truncate whitespace-nowrap',
    matched: 'font-semibold text-surface'
  }
} as const
