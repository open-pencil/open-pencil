/**
 * The theme editor: a tab for the theme's colors, corners, and font beside a window drawn in them,
 * and a tab for how it restyles each component.
 */
export default {
  slots: {
    tabs: 'flex min-h-0 flex-1 flex-col gap-3',
    content: 'flex min-h-0 flex-1 data-[state=inactive]:hidden',
    theme: 'flex min-h-0 min-w-0 flex-1 gap-4',
    fields: 'flex w-72 shrink-0 flex-col gap-3 overflow-y-auto pe-1',
    colors: 'grid grid-cols-3 gap-2',
    font: 'flex items-center gap-1.5',
    exact: 'flex flex-col gap-1 pt-2',
    exactRow: 'flex items-center gap-1',
    preview: 'flex min-w-0 flex-1 flex-col gap-1.5',
    previewLabel: 'text-2xs font-medium text-muted'
  }
} as const
