import selectTheme from './select'

/**
 * The field of a select: its trigger at a control's size, its value and chevron, and the labels and
 * separators it lays out in its list. The list and its items are the select's parts (`./select`).
 */
const appSelectTheme = {
  slots: {
    trigger: [selectTheme.slots.trigger, 'w-full min-w-0'],
    value: selectTheme.slots.value,
    chevron: selectTheme.slots.chevron,
    label: selectTheme.slots.label,
    separator: selectTheme.slots.separator
  },
  variants: {
    /** The control scale in `theme/control.ts`, with the padding and text of an input that size. */
    size: {
      xs: { trigger: 'h-6 px-1.5 text-2xs' },
      sm: { trigger: 'h-7 px-2.5 text-xs' },
      md: { trigger: 'h-8 px-3 text-xs' },
      lg: { trigger: 'h-9 px-3 text-sm' }
    }
  },
  defaultVariants: { size: 'xs' as const }
}

export type AppSelectTheme = typeof appSelectTheme
export default appSelectTheme
