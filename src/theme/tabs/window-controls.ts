const windowControlsTheme = {
  slots: {
    // On the physical right in either reading direction, in the order the system draws them, and
    // above a modal dialog's overlay and the drag strip over it (`TitleBarDragStrip.vue`), taking
    // presses while the dialog turns them off for the page, as the system's own buttons would.
    root: 'pointer-events-auto relative z-46 flex shrink-0 self-stretch rtl:order-first',
    buttons: 'flex h-full',
    button: 'flex cursor-default items-center justify-center text-surface transition-colors',
    icon: ''
  },
  variants: {
    // Windows 11's caption buttons: full height, in Segoe's own glyphs; their size stays native
    // whatever the interface scale (`src/components/shell/WindowControls.vue`). Linux: GNOME's
    // round buttons, spaced inside the row.
    look: {
      windows: {
        button: 'h-full hover:bg-hover data-hovered:bg-hover',
        icon: 'leading-none'
      },
      linux: {
        buttons: 'items-center gap-3 pe-3 ps-2',
        button: 'size-6 rounded-full bg-hover hover:bg-border',
        icon: 'size-3.5'
      }
    },
    // Windows' close button turns red under the pointer.
    danger: {
      true: { button: 'hover:bg-error-fill hover:text-white' },
      false: {}
    }
  },
  defaultVariants: {
    look: 'windows' as const,
    danger: false
  }
}

export type WindowControlsTheme = typeof windowControlsTheme
export default windowControlsTheme
