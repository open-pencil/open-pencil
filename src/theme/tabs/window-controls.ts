const windowControlsTheme = {
  slots: {
    // On the physical right in either reading direction, in the order the system draws them, and
    // above a modal dialog's overlay and the drag strip over it (`TitleBarDragStrip.vue`), taking
    // presses while the dialog turns them off for the page, as the system's own buttons would.
    root: 'pointer-events-auto relative z-46 flex shrink-0 self-stretch',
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
      // Adwaita's title buttons: a translucent circle of the text colour that darkens under the
      // pointer and when pressed, around a 16 px symbolic glyph, faded while the window is in the
      // background.
      linux: {
        buttons: 'items-center gap-3',
        button:
          'size-6 rounded-full bg-surface/10 transition-opacity hover:bg-surface/15 active:bg-surface/30 in-data-backdrop:opacity-50 in-data-backdrop:hover:opacity-100',
        icon: 'size-4'
      },
      // The GTK theme's own title buttons, drawn by GTK in each state
      // (`src/app/shell/title-bar/button-theme.ts`); the drawn Linux look stands in until then.
      gtk: {
        buttons: 'items-center',
        button:
          'bg-(image:--normal) bg-contain bg-center bg-no-repeat hover:bg-(image:--hover) active:bg-(image:--pressed) in-data-backdrop:not-hover:bg-(image:--backdrop)'
      }
    },
    // Which physical end of the tab bar the buttons sit at, as the system lays them out; the
    // buttons keep their own left-to-right order in either reading direction.
    side: {
      left: { root: 'rtl:order-last' },
      right: { root: 'rtl:order-first' }
    },
    // Windows' close button turns red under the pointer.
    danger: {
      true: { button: 'hover:bg-error-fill hover:text-white' },
      false: {}
    }
  },
  // The drawn Linux buttons keep off the window's edge; Windows' reach it, as its caption buttons
  // do. The GTK theme's buttons take its title bar's spacing (`WindowControls.vue`).
  compoundVariants: [
    { look: 'linux', side: 'left', class: { buttons: 'ps-3 pe-1' } } as const,
    { look: 'linux', side: 'right', class: { buttons: 'ps-2 pe-3' } } as const
  ],
  defaultVariants: {
    look: 'windows' as const,
    side: 'right' as const,
    danger: false
  }
}

export type WindowControlsTheme = typeof windowControlsTheme
export default windowControlsTheme
