import { focusStyles } from '@open-pencil/theme'

/**
 * A coding agent's controls in the composer: its model with the thinking level, and widened access;
 * its mode is an icon button beside the composer's others. Every control in the row looks the same,
 * muted text with a hover fill, and colour is kept for widened access. Access folds to its warning
 * icon in a row narrower than 16rem. The model control folds by the room left to it (the `model`
 * container): to its thinking level, or to its icon when it has none, with the name in its tooltip.
 */
export default {
  slots: {
    control: [
      'flex h-6 min-w-0 shrink-0 items-center gap-1 rounded border-none bg-transparent px-1.5 text-3xs text-muted hover:bg-hover hover:text-surface data-[state=open]:bg-hover',
      focusStyles.ring
    ],
    /** The model control gives way first: its name shortens before anything leaves the row. */
    modelControl: [
      'flex h-6 min-w-0 shrink items-center gap-1 overflow-hidden rounded border-none bg-transparent px-1.5 text-3xs text-muted hover:bg-hover hover:text-surface data-[state=open]:bg-hover',
      focusStyles.ring
    ],
    chevron: 'size-2.5 shrink-0',
    icon: 'size-3 shrink-0',
    /** The agent's icon beside its name; with little room the thinking level shows alone. */
    modelIcon: 'hidden size-4 shrink-0 @[10rem]/model:block',
    /** The profile's name, which the tooltip and the menu carry when there is no room for it. */
    model: 'hidden min-w-0 truncate @[10rem]/model:inline',
    /** The thinking level after the name, set apart by a dot when the name shows. */
    level: 'shrink-0 @[10rem]/model:before:me-1 @[10rem]/model:before:content-["·"]',
    /** Widened access: its words when there is room, its warning icon always. */
    accessIcon: 'size-3 shrink-0 text-warning',
    accessLabel: 'hidden max-w-24 truncate @[16rem]:inline',
    modeContent: 'w-64 max-w-[calc(100vw-1rem)]',
    description: 'block text-4xs text-muted whitespace-normal',
    menuValue: 'ms-auto text-2xs text-muted',
    menuIndicator: 'flex size-3.5 shrink-0 items-center justify-center text-primary'
  },
  variants: {
    /** Without a level the name needs less room: it shows from 6rem, and the icon alone below. */
    levelless: {
      true: { modelIcon: 'block', model: '@[6rem]/model:inline' }
    }
  }
} as const
