import { motionStyles } from '../motion/styles'

/** A reply's own details: the tokens it used, and its text's corner. */
export default {
  slots: {
    /** A reply's text fits it, as a request does, up to the chat's whole width. */
    bubble:
      'group/response relative w-fit max-w-full rounded-xl rounded-ss-md bg-hover px-3 py-2 text-xs leading-relaxed text-surface',
    // Under the reply when the setting shows usage always.
    usage: 'inline-flex items-center gap-2 px-2 text-2xs text-muted',
    // The copy button, after the usage when it shows on hover, over the last line's end, shown
    // when the text is hovered or focused. It fades out the end of a full last line beneath it, toward the line's
    // end in either direction; a narrow chat fades over less of the line.
    corner: [
      'absolute inset-e-1 bottom-1 flex h-6 max-w-[calc(100%-0.5rem)] items-center text-2xs whitespace-nowrap text-muted opacity-0 [--fade:2rem] group-focus-within/response:opacity-100 group-hover/response:opacity-100 @max-[16rem]/reply:[--fade:0.75rem]',
      motionStyles.reveal
    ],
    // One line of whole parts: a part that does not fit wraps onto a line nobody sees, and the
    // empty item before them lets even the first one go.
    parts: 'flex h-6 min-w-0 flex-1 flex-wrap justify-end overflow-hidden',
    part: 'flex h-6 items-center px-1',
    // Over the room the last paragraph leaves it, after the usage when that shows.
    copy: 'flex h-6 shrink-0 items-center bg-hover text-muted'
  },
  variants: {
    // The text holding the copy button leaves room for it, as a chat leaves room for a message's
    // time, so the button never covers a word: at the end of a last paragraph, heading, or list
    // item, where a full last line puts the room on a line of its own, and under a last block
    // that ends in no line of text, such as a code block or a table.
    copies: {
      true: {
        bubble: [
          "[&_.markdown-content>:is(p,h1,h2,h3,h4,h5,h6):last-child]:after:inline-block [&_.markdown-content>:is(p,h1,h2,h3,h4,h5,h6):last-child]:after:w-6 [&_.markdown-content>:is(p,h1,h2,h3,h4,h5,h6):last-child]:after:content-['']",
          "[&_.markdown-content>:is(ul,ol):last-child>li:last-child]:after:inline-block [&_.markdown-content>:is(ul,ol):last-child>li:last-child]:after:w-6 [&_.markdown-content>:is(ul,ol):last-child>li:last-child]:after:content-['']",
          // Tailwind's has variant wraps this in :is(), making WebKit rescan unrelated DOM on removal.
          '[&:has(.markdown-content>:last-child:not(p,h1,h2,h3,h4,h5,h6,ul,ol))]:pb-8'
        ]
      },
      false: {}
    },
    // The first part shown carries the fade; the line shows again where a dropped part was.
    lead: {
      true: {
        part: 'bg-[linear-gradient(to_right,transparent,var(--color-hover)_var(--fade))] ps-(--fade) rtl:bg-[linear-gradient(to_left,transparent,var(--color-hover)_var(--fade))]'
      },
      false: { part: 'bg-hover' }
    }
  }
} as const
