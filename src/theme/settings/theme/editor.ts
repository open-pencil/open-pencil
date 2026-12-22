/**
 * The theme editor: the theme's colors and corners beside a preview in them, and every exact color
 * folded away under them.
 */
export default {
  slots: {
    body: 'grid gap-5 md:grid-cols-[minmax(0,1fr)_auto]',
    // The colors lay out by the room the fields get beside the preview, not by the window.
    fields: '@container/theme-fields flex min-w-0 flex-col gap-3',
    colors: 'grid grid-cols-1 gap-3 @md/theme-fields:grid-cols-3',
    preview: 'flex flex-col gap-1.5 md:sticky md:top-0 md:self-start',
    previewLabel: 'text-2xs text-muted',
    exact: 'grid grid-cols-1 gap-x-3 gap-y-1.5 pt-2 @xl/theme-fields:grid-cols-2',
    exactRow: 'flex min-w-0 items-center gap-1'
  }
} as const
