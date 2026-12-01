import { focusStyles } from '@open-pencil/theme'

const layerTreeTheme = {
  slots: {
    // No padding here: scrolled names would show through it beside the buttons pinned to the edge.
    viewport: 'h-full overflow-auto text-2xs',
    // The background is a variable so the edge fade beside the trailing part can end in it.
    row: 'group/row relative flex w-full cursor-pointer items-center gap-(--layer-row-gap) rounded border-none bg-(--layer-row-bg) text-start text-2xs text-surface',
    // Everything before the buttons, indented by depth. The indent is here and not on the row,
    // since a sticky part stays inside its row's padding and the buttons must reach the edge.
    content: 'flex h-full min-w-0 flex-1 items-center gap-(--layer-row-gap)',
    disclosure:
      'flex w-(--layer-row-disclosure) shrink-0 cursor-pointer items-center justify-center text-current transition-transform',
    disclosurePlaceholder: 'w-(--layer-row-disclosure) shrink-0',
    icon: 'size-(--layer-row-icon) shrink-0',
    label: 'flex min-w-0 flex-1 items-center gap-(--layer-row-badge-gap)',
    name: 'min-w-0 overflow-hidden whitespace-nowrap ltr:data-cut:mask-r-from-[calc(100%-var(--layer-row-name-fade))] rtl:data-cut:mask-l-from-[calc(100%-var(--layer-row-name-fade))]',
    modeBadge: [
      'relative flex shrink-0 items-center overflow-hidden rounded-full border-(length:--layer-row-badge-border) border-current/40 px-(--layer-row-badge-padding) text-(length:--layer-row-badge-text) leading-3.5',
      focusStyles.ring
    ],
    modeFull: 'flex w-max shrink-0 items-center whitespace-nowrap',
    moreModes: 'shrink-0 ps-1 opacity-70',
    // The issue mark and buttons stay at the panel's edge however far the rows scroll sideways.
    // While they show, they sit on the row's own background so a long name runs under them.
    // While the rows run past the panel's edge, names and badges fade out at the edge, or just
    // before this part while it shows, as a cut name fades.
    trailing: [
      'sticky inset-e-0 flex shrink-0 items-center gap-(--layer-row-gap) pe-(--layer-row-gap) [&_[data-issue-severity]]:size-(--layer-row-issue-mark)',
      'before:pointer-events-none before:absolute before:inset-y-0 before:inset-e-0 before:hidden before:w-(--layer-row-name-fade) before:from-transparent before:to-(--layer-row-bg) in-data-overflow-end:before:block ltr:before:bg-linear-to-r rtl:before:bg-linear-to-l'
    ],
    actions: 'flex shrink-0 items-center gap-(--layer-row-action-gap)',
    action: [
      'flex size-(--layer-row-action) items-center justify-center rounded text-current hover:bg-white/15',
      focusStyles.ring
    ],
    actionIcon: 'size-3',
    dropIndicator: 'pointer-events-none absolute bg-accent',
    renameRow: 'group/row relative flex w-full items-center pe-1 text-2xs text-surface',
    renameIcon: 'size-3 shrink-0 opacity-70',
    renameInput:
      'min-w-0 flex-1 rounded border border-accent bg-input px-1 py-0 text-2xs text-surface outline-none'
  },
  variants: {
    selected: {
      true: { row: 'text-on-accent [--layer-row-bg:var(--color-panel-selected)]' },
      false: {
        row: 'text-surface [--layer-row-bg:var(--color-panel)] hover:[--layer-row-bg:var(--color-hover)]'
      }
    },
    focused: {
      true: {},
      false: {}
    },
    dragging: {
      true: { row: 'opacity-30' },
      false: {}
    },
    visible: {
      true: {},
      false: {}
    },
    component: {
      true: { icon: 'text-component opacity-100' },
      false: { icon: 'opacity-70' }
    },
    slot: {
      true: { icon: 'text-slot opacity-100', label: 'text-slot' },
      false: {}
    },
    expanded: {
      // Mirrored, the chevron points left and turns the other way to point down when open.
      true: { disclosure: 'rotate-90 rtl:-rotate-90' },
      false: { disclosure: 'rotate-0' }
    },
    compactModes: {
      true: { modeFull: 'invisible absolute inset-e-0 top-0' },
      false: {}
    },
    trailingShown: {
      true: { trailing: 'bg-inherit before:inset-e-full' },
      false: {
        trailing:
          'group-focus-within/row:bg-inherit group-hover/row:bg-inherit group-focus-within/row:before:inset-e-full group-hover/row:before:inset-e-full'
      }
    },
    actionsVisible: {
      true: {},
      false: {
        actions:
          'pointer-events-none absolute inset-e-1 opacity-0 group-hover/row:pointer-events-auto group-hover/row:static group-hover/row:opacity-100 group-focus-within/row:pointer-events-auto group-focus-within/row:static group-focus-within/row:opacity-100'
      }
    },
    actionActive: {
      true: { actionIcon: 'opacity-100' },
      false: {
        actionIcon: 'opacity-0 group-hover/row:opacity-70 group-focus-within/row:opacity-70'
      }
    },
    childDropTarget: {
      true: {
        row: 'text-surface [--layer-row-bg:color-mix(in_oklab,var(--color-accent)_15%,var(--color-panel))] hover:[--layer-row-bg:color-mix(in_oklab,var(--color-accent)_15%,var(--color-panel))]'
      },
      false: {}
    },
    dropPosition: {
      child: {
        dropIndicator: 'inset-y-1 rounded border border-accent bg-accent/10'
      },
      above: { dropIndicator: 'top-0 h-0.5' },
      below: { dropIndicator: 'bottom-0 h-0.5' }
    }
  },
  compoundVariants: [
    {
      selected: true,
      focused: true,
      class: { icon: 'text-on-accent opacity-100' }
    },
    {
      selected: true,
      focused: false,
      class: { row: 'text-surface [--layer-row-bg:var(--color-panel-selected-muted)]' }
    },
    // A hidden layer dims while its name still reads at 4.5:1. Once selected, fading the row would
    // fade its highlight too, so only the icon dims.
    { visible: false, selected: false, class: { row: 'opacity-65' } },
    { visible: false, selected: true, class: { icon: 'opacity-50' } }
  ],
  defaultVariants: {
    selected: false,
    focused: false,
    dragging: false,
    visible: true,
    component: false,
    slot: false,
    expanded: false,
    actionsVisible: true,
    trailingShown: true,
    actionActive: false,
    childDropTarget: false,
    compactModes: false
  }
}

export type LayerTreeTheme = typeof layerTreeTheme
export default layerTreeTheme
