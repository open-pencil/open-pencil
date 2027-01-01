/**
 * The theme editor's Components tab: the components a theme can restyle down one side, and the
 * chosen one beside it, in every variant and state above the classes and defaults a theme gives it.
 */
export default {
  slots: {
    root: 'flex min-h-0 min-w-0 flex-1 gap-4',
    list: 'flex w-44 shrink-0 flex-col gap-2',
    items: 'flex min-h-0 flex-1 flex-col gap-px overflow-y-auto',
    item: 'flex h-7 w-full shrink-0 cursor-pointer items-center gap-2 rounded px-2 text-start font-mono text-2xs text-muted hover:bg-hover hover:text-surface data-[active=true]:bg-hover data-[active=true]:text-surface',
    changed: 'ms-auto size-1.5 shrink-0 rounded-full bg-accent',
    detail: 'flex min-w-0 flex-1 flex-col gap-3',
    fields: 'flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pe-1',
    header: 'flex items-center gap-2',
    title: 'font-mono text-sm font-semibold text-surface',
    description: 'text-2xs text-muted',
    specimen: 'max-h-64 shrink-0 overflow-y-auto rounded-lg border border-border bg-panel p-4',
    section: 'flex flex-col gap-2',
    sectionTitle: 'text-2xs font-semibold text-surface',
    field: 'grid grid-cols-[8rem_minmax(0,1fr)] items-center gap-2',
    fieldLabel: 'truncate font-mono text-2xs text-muted',
    values: 'flex flex-col gap-2 pt-2'
  }
} as const
