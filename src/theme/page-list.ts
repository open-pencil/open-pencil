import { focusStyles } from '@open-pencil/theme'

const pageListTheme = {
  slots: {
    panel: 'flex min-h-0 flex-1 flex-col',
    header: 'flex shrink-0 items-center justify-between px-3 py-1.5',
    title: 'min-w-0 flex-1 truncate text-2xs font-semibold text-surface',
    search: 'shrink-0 px-2 pb-1',
    add: [
      'cursor-pointer rounded border-none bg-transparent px-1 text-base leading-none text-muted hover:bg-hover hover:text-surface',
      focusStyles.ring
    ],
    body: 'min-h-0 flex-1 overflow-hidden',
    viewport: 'h-full overflow-x-hidden overflow-y-auto px-1 pb-1',
    row: 'relative cursor-grab active:cursor-grabbing',
    dropIndicator: 'pointer-events-none absolute inset-x-1 z-10 h-0.5 rounded-full bg-accent',
    renameRow: 'flex h-6 w-full items-center gap-1.5 rounded px-2',
    icon: 'size-3 shrink-0 opacity-70',
    renameInput:
      'min-w-0 flex-1 rounded border border-accent bg-input px-1 py-0 text-2xs text-surface outline-none',
    divider: 'my-1 flex cursor-pointer items-center px-2',
    dividerLine: 'h-px flex-1 bg-border',
    item: [
      'flex h-6 w-full cursor-pointer items-center gap-1.5 rounded border-none px-2 text-start text-2xs aria-pressed:bg-accent/20 aria-pressed:text-accent',
      focusStyles.ring
    ],
    label: 'min-w-0 flex-1 truncate',
    /** Right-aligned page badges, such as who works on the page. */
    trailing: 'flex shrink-0 items-center gap-1.5'
  },
  variants: {
    active: {
      true: { item: 'bg-hover text-surface' },
      false: { item: 'bg-transparent text-muted hover:bg-hover hover:text-surface' }
    },
    dragging: {
      true: { row: 'opacity-60' },
      false: {}
    },
    dropPosition: {
      before: { dropIndicator: 'top-0' },
      after: { dropIndicator: 'bottom-0' },
      inside: { item: 'bg-accent/20 text-accent' }
    }
  },
  defaultVariants: {
    active: false,
    dragging: false
  }
}

export type PageListTheme = typeof pageListTheme
export default pageListTheme
