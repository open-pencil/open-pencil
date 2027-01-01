/** A theme as a chip: its background, a bar of its text, and a dot of its accent. */
export default {
  slots: {
    root: 'flex h-4 w-6 shrink-0 items-center gap-0.5 rounded-sm border border-border px-0.5',
    text: 'h-1 flex-1 rounded-full',
    accent: 'size-1.5 shrink-0 rounded-full'
  }
} as const
