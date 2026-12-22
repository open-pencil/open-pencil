import { panelFieldBase, panelFieldState } from '#theme/panel/field/base'

const defaultInputBase =
  'min-w-0 rounded-md border border-border bg-input text-surface outline-none hover:border-muted/60 focus:border-panel-focus focus:ring-1 focus:ring-accent/25 disabled:cursor-not-allowed disabled:opacity-60'

export const inputAdornment = {
  root: 'relative flex min-w-0 shrink-0 items-center',
  leading: 'pointer-events-none absolute inset-y-0 flex items-center text-muted',
  /** Where the icon sits: in a form, or in a field of a panel's height, as in a picker's search. */
  leadingInset: { form: 'inset-s-3', panel: 'inset-s-2' },
  trailing: 'absolute inset-y-0 inset-e-2 flex items-center gap-1 text-muted'
}

/** A text or number field, in the app's default tone or the property panel's. */
export const inputTheme = {
  base: 'w-full tabular-nums',
  variants: {
    tone: {
      default: defaultInputBase,
      panel: panelFieldBase
    },
    size: {
      xs: 'h-6 px-2 text-2xs',
      sm: 'h-7 px-2.5 text-xs',
      md: 'h-8 px-3 text-xs',
      lg: 'h-9 px-3 text-sm'
    },
    density: {
      compact: '',
      comfortable: 'h-12 px-3.5 text-base'
    },
    state: panelFieldState
  },
  defaultVariants: {
    tone: 'default' as const,
    size: 'xs' as const,
    state: 'idle' as const
  }
}
