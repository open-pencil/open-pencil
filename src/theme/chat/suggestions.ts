/**
 * Example requests in an empty chat: what the AI can be asked for as a wrap of chips, and under
 * a chip its requests as a short list, each a title over the start of its text. The height of
 * the longest list is kept, so opening a chip moves nothing above it.
 */
export default {
  slots: {
    root: 'flex min-h-60 w-full flex-col gap-1.5',
    groups: 'flex flex-wrap justify-center gap-1.5',
    header: 'flex items-center gap-1 text-2xs font-medium text-muted',
    list: 'flex flex-col gap-1 motion-safe:animate-in motion-safe:duration-200 motion-safe:fade-in',
    rowIcon: 'size-3.5',
    rowText: 'truncate'
  }
} as const
