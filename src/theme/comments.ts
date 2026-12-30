import { focusStyles } from '@open-pencil/theme'

/** A pin's bubble is this many pixels square: `p-1` around a 24px avatar, or `size-8`. */
export const COMMENT_PIN_SIZE = 32

/**
 * Pins whose bubbles come closer than this on screen, across or down, show as one count bubble,
 * as in Figma, where pins 30px apart stay apart and 26px apart merge.
 */
export const COMMENT_CLUSTER_GAP = 28

/** Canvas comments: pins, the thread card beside a pin, and the list in the right sidebar. */
export default {
  slots: {
    // Below the toolbar and other floating UI, above the canvas.
    layer: 'pointer-events-none absolute inset-0 z-0',
    // Pins sit at their zoomed canvas positions in here; panning only moves this layer.
    pins: 'absolute top-0 inset-s-0',
    // A 32px speech bubble whose square corner points at the commented spot, as Figma draws it;
    // hovering opens it in place into a preview of the comment.
    // The active pin is ringed in the accent, so focus keeps the same ring rather than focusStyles.
    pin: [
      '[&:where([data-spread])]:z-10 focus-visible:z-20 hover:z-30 data-[dragging]:z-40',
      'group/pin pointer-events-auto absolute flex w-max -translate-y-full cursor-pointer touch-none items-start rounded-2xl rounded-es-none bg-panel p-1 text-start shadow-md ring-1 ring-black/10 outline-none select-none hover:shadow-lg focus-visible:ring-2 focus-visible:ring-accent data-[active]:ring-2 data-[active]:ring-accent data-[draft]:pointer-events-none data-[draft]:size-8 data-[draft]:bg-accent data-[dragging]:cursor-grabbing data-[dragging]:shadow-lg data-[resolved]:grayscale',
      'motion-safe:data-[spread=open]:animate-in data-[spread=open]:fade-in data-[spread=open]:ease-out [--tw-enter-translate-x:var(--pin-x)] [--tw-enter-translate-y:var(--pin-y)]',
      'motion-safe:data-[spread=closing]:animate-out data-[spread=closing]:fade-out data-[spread=closing]:ease-in data-[spread=closing]:pointer-events-none [--tw-exit-translate-x:var(--pin-x)] [--tw-exit-translate-y:var(--pin-y)]'
    ],
    // Grows from nothing to its content's size, so the bubble opens smoothly in both directions.
    pinPreview:
      'grid grid-cols-[0fr] grid-rows-[0fr] opacity-0 transition-[grid-template-columns,grid-template-rows,opacity] duration-150 ease-out group-hover/pin:grid-cols-[1fr] group-hover/pin:grid-rows-[1fr] group-hover/pin:opacity-100 group-focus-visible/pin:grid-cols-[1fr] group-focus-visible/pin:grid-rows-[1fr] group-focus-visible/pin:opacity-100 motion-reduce:transition-none',
    // Pins crowded together when zoomed out, as one round bubble with their count, as in Figma.
    cluster: [
      'pointer-events-auto absolute flex size-16 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-panel text-sm font-medium text-surface shadow-md ring-1 ring-black/10 select-none hover:shadow-lg',
      'motion-safe:data-[returning]:animate-in data-[returning]:fade-in data-[returning]:zoom-in-95',
      focusStyles.ringStrong
    ],
    pinPreviewClip: 'min-h-0 min-w-0 overflow-hidden',
    pinPreviewBody: 'flex w-max max-w-56 flex-col py-0.5 pe-2 ps-2 text-xs',
    pinText: 'line-clamp-2 break-words text-surface',
    card: 'flex max-h-[min(28rem,70vh)] w-80 flex-col overflow-hidden p-0',
    // A new comment is the composer alone, floating beside its pin, as in Figma.
    draftCard:
      'w-72 rounded-[1.25rem] p-0 focus-within:shadow-[0_0_0_1px_var(--color-accent),0_8px_30px_rgb(0_0_0/0.4)]',
    threadCard: 'flex min-h-0 flex-col',
    thread: 'flex min-h-0 flex-col gap-3 overflow-y-auto px-3 py-2.5',
    message: 'group/message grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2 gap-y-0.5',
    messageMeta: 'flex h-6 min-w-0 items-center gap-1.5 text-xs',
    messageAuthor: 'min-w-0 truncate font-semibold text-surface',
    messageTime: 'shrink-0 text-2xs text-muted',
    messageActions:
      'ms-auto flex shrink-0 opacity-0 group-focus-within/message:opacity-100 group-hover/message:opacity-100',
    messageText: 'col-start-2 min-w-0 text-xs break-words text-surface',
    // New to this account since it read the thread: a dot on the pin's corner, or before the name.
    unreadDot:
      'pointer-events-none absolute -top-0.5 -inset-e-0.5 size-2.5 rounded-full bg-accent ring-2 ring-panel',
    // Someone a comment names, in the accent, as Figma marks mentions.
    mention: 'font-medium text-primary',
    composerSlot: 'border-t border-border p-2',
    // One line with the send button beside it, growing as the comment does, as in Figma.
    // People offered for an `@`, just above the composer, as menus are drawn.
    mentions: 'absolute bottom-full inset-s-0 z-10 mb-1 w-56',
    composer:
      'relative flex items-end gap-1 rounded-lg border border-border bg-input py-1 pe-1 ps-3 focus-within:border-panel-focus focus-within:ring-1 focus-within:ring-accent/25',
    composerInput:
      'max-h-40 min-w-0 flex-1 resize-none bg-transparent py-0.5 text-xs leading-5 text-surface outline-none placeholder:text-muted',
    panel: 'flex min-h-0 flex-1 flex-col',
    panelSearch: 'shrink-0 border-b border-border px-3 py-2',
    list: 'min-h-0 flex-1 overflow-y-auto',
    item: 'group/item relative border-b border-border/60 hover:bg-hover data-[active]:bg-panel-selected-muted',
    itemButton:
      'flex w-full cursor-pointer flex-col gap-1 px-3 py-2.5 text-start text-xs outline-none focus-visible:bg-hover',
    itemTop: 'flex h-6 items-center gap-1.5 pe-14',
    itemPlace: 'min-w-0 truncate text-2xs text-muted',
    itemMeta: 'flex min-w-0 items-baseline gap-1.5',
    itemText: 'line-clamp-3 min-w-0 break-words text-surface/80',
    itemReplies: 'text-2xs text-muted',
    itemActions:
      'invisible absolute top-2 inset-e-2 flex gap-0.5 group-focus-within/item:visible group-hover/item:visible group-data-[menu-open]/item:visible'
  },
  variants: {
    /** A dot in line with the text it marks, rather than on a pin's corner. */
    inline: {
      true: { unreadDot: 'static size-1.5 shrink-0 self-center ring-0' }
    },
    /** A composer that is its card's whole content and takes the card's edge. */
    bare: {
      true: {
        composer:
          'rounded-[1.25rem] border-0 bg-transparent py-1.5 pe-1.5 focus-within:border-0 focus-within:ring-0'
      }
    }
  }
} as const
