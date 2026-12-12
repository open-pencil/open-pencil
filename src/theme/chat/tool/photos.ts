export default {
  slots: {
    // Framed like the JSON viewer it replaces, as web search sources are.
    root: 'max-h-64 divide-y divide-border overflow-x-hidden overflow-y-auto rounded border border-border bg-panel',
    result: 'flex min-w-0 items-center gap-2 px-2 py-1.5',
    thumbnail: 'size-10 shrink-0 rounded bg-input object-cover',
    details: 'min-w-0 space-y-0.5',
    layer: 'font-mono text-3xs break-words text-muted',
    description: 'line-clamp-2 text-2xs text-surface first-letter:uppercase',
    missing: 'flex size-10 shrink-0 items-center justify-center rounded bg-input',
    missingIcon: 'size-4 text-muted',
    // Whole, wrapping: a long name must not cut off the service the credit names.
    credit: 'min-w-0 break-words text-2xs text-muted',
    // Whole: it can name the layer before the reason.
    failure: 'break-words text-2xs text-muted'
  }
} as const
