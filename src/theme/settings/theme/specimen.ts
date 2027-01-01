/**
 * A component in every variant and state, as the theme editor shows it: labelled groups of rows,
 * like a component's page in a design system's documentation.
 */
export default {
  slots: {
    root: 'flex flex-col gap-4 text-xs text-surface',
    group: 'flex flex-col gap-1.5',
    /** A variant's name and value, or a state's, as a theme file writes them. */
    label: 'font-mono text-3xs text-muted',
    row: 'flex flex-wrap items-center gap-2',
    column: 'flex flex-col items-start gap-2',
    cell: 'flex min-w-0 flex-col gap-1',
    caption: 'text-3xs text-muted'
  }
} as const
