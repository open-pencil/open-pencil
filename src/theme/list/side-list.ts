import { focusStyles } from '@open-pencil/theme'

/** A side list of places, drawn like the Settings dialog's sections: groups split by rules, headings, 28px rows with icons. */
export default {
  slots: {
    root: 'flex h-full w-64 shrink-0 flex-col overflow-y-auto border-e border-border bg-panel',
    group: 'flex flex-col gap-0.5 border-t border-border p-2 first:border-t-0',
    scroll: 'flex min-h-0 flex-1 flex-col overflow-y-auto',
    footer: 'flex shrink-0 flex-col gap-0.5 border-t border-border p-2',
    header: 'flex h-7 shrink-0 items-center justify-between pe-0.5 ps-2',
    title: 'text-2xs font-semibold text-muted',
    actions: 'flex items-center gap-0.5',
    items: 'flex flex-col gap-0.5',
    item: [
      'group flex h-7 w-full shrink-0 cursor-pointer items-center gap-2 rounded border-none bg-transparent px-2 text-start text-xs text-muted transition-colors hover:bg-hover hover:text-surface data-[active=true]:bg-hover data-[active=true]:text-surface',
      focusStyles.ring
    ],
    icon: 'size-3.5 shrink-0',
    label: 'min-w-0 flex-1 truncate',
    trailing: 'flex shrink-0 items-center gap-1.5 text-2xs text-muted tabular-nums',
    attention: 'size-3.5 text-warning'
  }
} as const
