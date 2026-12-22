import { focusStyles } from '@open-pencil/theme'

import { motionStyles } from '@/theme/motion/styles'
import { floatingSurface } from '@/theme/overlay/surface'

export const designCheckTheme = {
  slots: {
    root: 'flex min-h-0 flex-1 flex-col',
    toolbar: 'flex shrink-0 flex-col gap-2 border-b border-border px-3 pt-2 pb-2',
    toolbarRow: 'flex min-w-0 items-center gap-1',
    filters: 'flex min-w-0 flex-1 items-center gap-0.5',
    filterGroup: 'flex items-center gap-0.5',
    filter: [
      'flex h-6 cursor-pointer items-center gap-1 rounded px-1.5 text-2xs text-surface tabular-nums hover:bg-hover data-[state=off]:text-muted data-[state=off]:[&_svg]:opacity-50',
      focusStyles.ring
    ],
    list: 'min-h-0 flex-1 overflow-x-hidden overflow-y-auto pb-2',
    status: 'px-3 py-2 text-2xs text-muted',
    // Group slots override the matching AppCollapsible slots.
    group: 'group/issue border-b border-border/60 last:border-b-0',
    groupHeader: 'group/header relative h-8 gap-0 pe-2 ps-1.5',
    groupTrigger: ['h-7 cursor-pointer gap-1.5 rounded pe-1 text-2xs', focusStyles.ring],
    chevron: 'size-3 text-muted',
    groupLabel: 'flex min-w-0 flex-1 items-center gap-1.5',
    groupTitle: 'block min-w-0 truncate font-semibold',
    groupCount:
      'ms-auto shrink-0 pe-1 text-muted tabular-nums group-focus-within/header:invisible group-hover/header:invisible group-data-[menu-open]/issue:invisible',
    groupActions:
      'invisible absolute inset-y-0 inset-e-1.5 flex items-center gap-0.5 group-focus-within/header:visible group-hover/header:visible group-data-[menu-open]/issue:visible',
    rows: 'pb-1',
    rowItem: 'group/row relative',
    row: 'flex h-7 w-full cursor-default items-center gap-2 pe-2 ps-7 text-start text-2xs text-surface outline-none hover:bg-hover focus-visible:bg-hover data-[ignored]:text-muted data-[selected]:bg-panel-selected-muted data-[missing]:text-muted',
    rowIcon: 'size-3 shrink-0 text-muted',
    rowName: 'min-w-0 flex-1 truncate',
    rowTag: 'shrink-0 text-3xs text-muted',
    rowDetail: 'flex max-w-[50%] min-w-0 shrink items-center gap-1.5 text-muted tabular-nums',
    rowDetailText: 'truncate',
    // Like a group's actions, a row's take the place of its detail while it is hovered or focused;
    // the row leaves them room so a long name without a detail does not run under them.
    rowActions:
      'invisible absolute inset-y-0 inset-e-1.5 flex items-center gap-0.5 group-focus-within/row:visible group-hover/row:visible',
    rowFix: 'text-primary hover:text-primary',
    contrastSwatch:
      'flex h-3.5 shrink-0 items-center rounded-[0.1875rem] px-0.75 text-4xs leading-none font-semibold shadow-[inset_0_0_0_1px_rgb(0_0_0/0.12)]',
    swatch: 'size-2.5 shrink-0 rounded-[0.1875rem] shadow-[inset_0_0_0_1px_rgb(0_0_0/0.12)]',
    more: 'mb-1 ms-6'
  },
  variants: {
    actions: {
      0: {},
      1: {
        row: 'group-focus-within/row:pe-8 group-hover/row:pe-8',
        rowDetail: 'group-focus-within/row:invisible group-hover/row:invisible'
      },
      2: {
        row: 'group-focus-within/row:pe-15 group-hover/row:pe-15',
        rowDetail: 'group-focus-within/row:invisible group-hover/row:invisible'
      }
    }
  }
} as const

/** The Layers panel mark: a severity icon on a layer, a dot on a collapsed layer holding issues. */
export const layerIssueMarkTheme = {
  slots: {
    root: 'flex size-4 shrink-0 items-center justify-center',
    dot: 'size-1.5 rounded-full'
  },
  variants: {
    severity: {
      error: { dot: 'bg-error' },
      warning: { dot: 'bg-warning' },
      info: { dot: 'bg-muted' }
    }
  }
} as const

/** The page list badge: the count of errors and warnings, in the most severe color. */
export const pageIssueBadgeTheme = {
  base: 'flex h-3.5 min-w-3.5 shrink-0 items-center justify-center rounded-full px-1 text-4xs leading-none font-semibold tabular-nums',
  variants: {
    severity: {
      error: 'bg-error-fill text-white',
      warning: 'bg-warning text-panel'
    }
  }
} as const

export const issueTooltipTheme = {
  slots: {
    content: ['pointer-events-none z-50 w-64 py-1.5 text-2xs', floatingSurface, motionStyles.popup],
    header: 'flex items-center gap-1.5 px-2.5 pt-0.5 pb-1 font-semibold',
    headerIcon: 'size-3 shrink-0 text-muted',
    headerText: 'min-w-0 truncate',
    item: 'flex items-start gap-1.5 px-2.5 py-1',
    itemIcon: 'mt-px',
    itemBody: 'min-w-0 flex-1',
    itemTitle: 'truncate',
    itemDetail: 'truncate text-muted tabular-nums',
    itemLayerIcon: 'me-1 inline size-3 align-[-0.125rem]',
    // On the header's line after the name, which keeps most of the room when both are long.
    headerLocation: 'min-w-0 flex-1 truncate font-normal text-muted',
    more: 'px-2.5 py-1 ps-7 text-muted',
    hint: 'mt-1 border-t border-border px-2.5 pt-1.5 text-muted'
  },
  variants: {
    located: {
      true: { headerText: 'max-w-[60%] shrink-0' }
    }
  }
} as const
