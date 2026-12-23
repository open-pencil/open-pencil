/**
 * A theme at work: a layer list with a selected row, a property panel with a field and buttons, and
 * the canvas behind them, in the theme's own colors and corner radii.
 */
export default {
  slots: {
    root: 'flex h-72 w-full overflow-hidden rounded-lg border border-border bg-canvas text-xs text-surface @2xl/theme-editor:w-96',
    layers: 'flex w-36 shrink-0 flex-col gap-0.5 border-e border-border bg-panel p-2',
    heading: 'px-1.5 pb-1 text-2xs font-semibold text-muted',
    row: 'flex h-6 items-center gap-1.5 rounded px-1.5 hover:bg-hover',
    selected: 'flex h-6 items-center gap-1.5 rounded bg-panel-selected-muted px-1.5',
    icon: 'size-3.5 shrink-0 text-muted',
    componentIcon: 'size-3.5 shrink-0 text-component',
    canvas: 'relative flex min-w-0 flex-1 flex-col',
    frame: 'm-3 flex-1 rounded border border-panel-selected bg-panel-secondary',
    properties: 'flex flex-col gap-2 border-t border-border bg-panel p-2.5',
    description: 'text-2xs text-muted',
    field: 'flex items-center gap-2',
    fieldLabel: 'w-10 shrink-0 text-2xs text-muted',
    actions: 'flex items-center gap-1.5',
    link: 'ms-auto text-2xs text-primary',
    warning:
      'flex items-center gap-1.5 rounded border border-warning-border bg-warning-bg px-2 py-1 text-2xs text-warning'
  }
} as const
