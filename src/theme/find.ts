import { focusStyles } from '@open-pencil/theme'

/** The Find panel, in the Lint panel's toolbar and row sizes. */
export const findPanelTheme = {
  slots: {
    root: 'flex min-h-0 flex-1 flex-col',
    toolbar: 'flex shrink-0 flex-col gap-2 border-b border-border px-3 py-2',
    toolbarRow: 'flex min-w-0 items-center gap-1',
    status: 'min-w-0 flex-1 truncate text-2xs text-muted tabular-nums',
    menuIndicator: 'absolute inset-s-2',
    list: 'min-h-0 flex-1 overflow-x-hidden overflow-y-auto',
    page: 'flex h-7 items-end truncate px-3 pb-1 text-2xs font-semibold text-muted'
  }
} as const

/** A result: the layer's icon, and the match with the words around it. */
export const findRowTheme = {
  slots: {
    root: [
      'flex h-7 w-full cursor-default items-center gap-2 px-3 text-start text-2xs text-muted hover:bg-hover aria-[current]:bg-panel-selected-muted',
      focusStyles.ring
    ],
    icon: 'size-3 shrink-0',
    lines: 'flex min-w-0 flex-1 flex-col gap-0.5',
    line: 'truncate',
    matched: 'font-semibold text-surface'
  },
  variants: {
    tall: {
      true: { root: 'h-11' }
    },
    component: {
      true: { icon: 'text-component' }
    }
  }
} as const
