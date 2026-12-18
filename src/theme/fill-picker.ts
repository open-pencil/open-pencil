import { focusStyles } from '@open-pencil/theme'

const fillPickerTheme = {
  slots: {
    tab: [
      'flex size-6 cursor-pointer items-center justify-center rounded border-none p-0 text-muted transition-colors',
      focusStyles.ring
    ],
    barStop: [
      'absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-sm border-2 border-white/60 shadow-sm data-[dragging]:cursor-grabbing',
      focusStyles.ring
    ],
    listStop: 'flex items-center gap-0.5 py-0.5',
    meshPoint: 'border border-white/40',
    adjustment: 'flex h-7 items-center gap-2',
    adjustmentLabel: 'w-20 shrink-0 truncate text-xs text-surface'
  },
  variants: {
    active: {
      true: {
        tab: 'bg-hover text-surface',
        barStop: 'border-white',
        listStop: 'rounded bg-hover/50',
        meshPoint: 'border-white ring-1 ring-accent'
      },
      false: {
        tab: 'hover:bg-hover hover:text-surface'
      }
    },
    dragging: {
      true: { barStop: 'cursor-grabbing' },
      false: {}
    }
  },
  defaultVariants: {
    active: false,
    dragging: false
  }
}

export type FillPickerTheme = typeof fillPickerTheme
export default fillPickerTheme
