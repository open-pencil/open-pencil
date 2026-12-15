export default {
  slots: {
    root: 'flex flex-col bg-panel text-surface select-none',
    main: 'flex gap-4 px-5 pt-5 pb-4',
    icon: 'size-12 shrink-0',
    content: 'flex min-w-0 flex-1 flex-col',
    title: 'text-sm font-semibold text-surface',
    subtitle: 'mt-1 text-xs text-muted select-text',
    detail:
      'mt-3 flex max-h-72 min-h-0 flex-col gap-1 overflow-auto rounded-lg border border-border bg-input px-3 py-2 select-text',
    code: 'font-mono text-2xs break-all whitespace-pre-wrap text-surface',
    plan: 'text-xs',
    field: 'flex min-w-0 gap-2 text-2xs',
    fieldName: 'shrink-0 text-muted',
    fieldValue: 'min-w-0 font-mono break-all whitespace-pre-wrap text-surface',
    footer: 'flex min-h-14 shrink-0 items-center gap-2 border-t border-border px-5 py-3',
    waiting: 'text-2xs text-muted',
    /** One row: a long answer, such as a rule the agent offers to keep, shortens instead. */
    actions: 'ms-auto flex min-w-0 items-center justify-end gap-2',
    option: 'min-w-0 shrink',
    optionLabel: 'min-w-0 truncate'
  },
  variants: {
    /** Many answers: a column of full-width answers, each label whole, as the agent's prompt lists them. */
    stacked: {
      true: {
        footer: 'flex-col items-stretch',
        waiting: 'self-start',
        actions: 'ms-0 flex-col items-stretch',
        option: 'h-auto min-h-8 w-full justify-start py-1.5',
        optionLabel: 'text-start whitespace-normal'
      }
    }
  }
} as const
