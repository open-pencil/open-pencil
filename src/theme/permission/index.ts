export default {
  slots: {
    /**
     * The question's page: at most the window's page height (`--permission-max-height`, set by the
     * permission window), past which the detail shrinks and scrolls so the answers stay in view.
     */
    root: 'flex max-h-(--permission-max-height) flex-col overflow-hidden bg-panel text-surface select-none',
    /** Shrinks and scrolls past its first lines when a long reason would push the answers out of view. */
    header: 'flex min-h-16 shrink items-start gap-3 overflow-auto px-5 pt-5 pb-4',
    icon: 'size-10 shrink-0',
    /** Centred by margins, which keep its first line reachable once the header scrolls. */
    heading: 'my-auto flex min-w-0 flex-1 flex-col gap-1',
    title:
      'rounded-sm text-sm/5 font-semibold text-balance wrap-anywhere text-surface outline-none focus-visible:ring-2 focus-visible:ring-accent',
    subtitle: 'text-xs/4 wrap-anywhere text-muted select-text',
    /** The plan, command, files, page, or input, as wide as the window and scrolling on its own. */
    detail:
      'mx-5 mb-4 flex min-h-9 shrink flex-col gap-1 overflow-auto rounded-lg border border-border bg-input px-3 py-2.5 select-text',
    code: 'font-mono text-2xs/4 wrap-anywhere whitespace-pre-wrap text-surface',
    plan: 'text-xs',
    footer: 'flex shrink-0 items-center gap-2 border-t border-border px-5 py-3',
    waiting: 'shrink-0 text-2xs text-muted',
    actions: 'flex min-w-0 flex-1 items-center justify-end gap-2',
    /** A refusing answer, cut short with its whole name in a tooltip so the answers stay on one row. */
    reject: 'min-w-0',
    rejectLabel: 'truncate',
    /** The main answer, joined to the menu of the agent's other allowing answers when it has any. */
    split: 'flex max-w-3/5 min-w-0 shrink-0',
    main: 'min-w-0 data-[split]:rounded-e-none',
    mainLabel: 'truncate',
    more: 'rounded-s-none border-s border-current/20 px-1.5',
    /** Every other allowing answer whole, however long, within the window's width. */
    menu: 'max-w-[calc(100vw-2.5rem)]',
    menuItem: 'whitespace-normal wrap-anywhere'
  }
} as const
