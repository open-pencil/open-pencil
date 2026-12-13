/**
 * A plan the built-in chat wrote in Plan mode, after its reply: a card across the column with the
 * plan's spec and the action that builds it.
 */
export default {
  slots: {
    root: 'flex items-center gap-2 rounded-lg border border-border px-3 py-2',
    header: 'flex shrink-0 items-center gap-1.5 text-2xs font-medium text-muted',
    icon: 'size-3 shrink-0',
    spec: 'min-w-0 flex-1 truncate text-xs',
    actions: 'flex shrink-0 justify-end'
  }
} as const
