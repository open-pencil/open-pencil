/**
 * A theme drawn small, as a picker shows it: a panel beside the canvas with a selected row, text,
 * a field, and an accent button, every part in the theme's own colors and corner radii.
 */
export default {
  slots: {
    root: 'flex h-24 w-40 overflow-hidden rounded-lg border border-border bg-canvas',
    panel: 'flex w-24 flex-col gap-1.5 border-e border-border bg-panel p-2',
    selected: 'flex h-3.5 items-center rounded bg-panel-selected-muted px-1',
    strong: 'h-1.5 w-10 rounded-full bg-surface',
    muted: 'h-1.5 w-8 rounded-full bg-muted',
    field: 'mt-auto h-3.5 rounded border border-border bg-panel-field',
    canvas: 'flex flex-1 items-end justify-end p-2',
    action: 'h-3.5 w-8 rounded bg-accent'
  }
} as const
