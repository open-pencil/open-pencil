/** A reference sits in a line of text like a word: the tool call's node chip, inline. */
export default {
  slots: {
    // Browsers break a line on either side of a chip, even inside brackets, so the marks touching
    // it share a line with it; a long name leaves them room.
    held: 'whitespace-nowrap *:data-[slot=chat-reference]:max-w-[calc(100%-2em)]',
    root: 'mx-px inline-flex max-w-full cursor-pointer items-center gap-1 rounded border border-border bg-input px-1 align-[-0.2em] text-[0.92em] leading-[1.35] text-surface hover:border-accent hover:text-primary disabled:cursor-default disabled:hover:border-border disabled:hover:text-surface data-[present=false]:text-muted data-[present=false]:line-through',
    icon: 'size-3 shrink-0 text-muted',
    // The cap is on the name, a chip of 12rem less its icon, gap, padding, and border, so a bubble that fits its text fits a shortened chip too.
    label: 'max-w-41.5 truncate'
  }
} as const
