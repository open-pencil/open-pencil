import { focusStyles } from '@open-pencil/theme'

const tabBarTheme = {
  slots: {
    root: 'flex h-9 shrink-0 items-end border-b border-border bg-canvas',
    // A tab bar that is the title bar on Windows and Linux starts with the main menu
    // (`menusInTabBar` in `src/app/shell/title-bar`).
    mainMenu: 'mx-1 shrink-0 self-center',
    // Sized by its tabs until the bar runs out of room; then it scrolls and fades the clipped side.
    scroller:
      'scrollbar-none h-full min-w-0 scroll-px-8 overflow-x-auto ltr:data-overflow-end:mask-r-from-[calc(100%-2rem)] ltr:data-overflow-start:mask-l-from-[calc(100%-2rem)] rtl:data-overflow-end:mask-l-from-[calc(100%-2rem)] rtl:data-overflow-start:mask-r-from-[calc(100%-2rem)]',
    list: 'flex h-full items-end',
    // Keyboard focus outlines the whole tab, close button included. An inset outline paints above
    // the trigger's background and stays inside the scroller, which clips a ring on the trigger.
    item: 'group/tab flex h-full max-w-48 min-w-24 items-center border-e border-border pe-3 -outline-offset-1 outline-panel-focus has-[[role=tab]:focus-visible]:outline-1',
    trigger:
      'flex h-full min-w-0 flex-1 cursor-pointer touch-manipulation items-center gap-1.5 px-3 text-2xs transition-colors outline-none select-none',
    icon: 'size-3 shrink-0 opacity-50',
    label: 'min-w-0 flex-1 truncate',
    close: [
      'flex size-6 shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded transition-opacity group-hover/tab:opacity-100 hover:bg-hover sm:size-4',
      focusStyles.ring
    ],
    closeIcon: 'size-3',
    dirtyDot: 'size-1.5 shrink-0 rounded-full bg-accent',
    newTab: [
      'flex size-6 shrink-0 cursor-pointer touch-manipulation items-center justify-center self-center rounded text-muted transition-colors hover:bg-hover hover:text-surface ms-1.75',
      focusStyles.ring
    ],
    newIcon: 'size-4',
    scroll: [
      'flex size-6 shrink-0 cursor-pointer touch-manipulation items-center justify-center self-center rounded text-muted transition-colors hover:bg-hover hover:text-surface mx-0.5 data-start:order-first',
      focusStyles.ring
    ],
    scrollIcon: 'size-3.5'
  },
  variants: {
    // Home is pinned first as an icon, the way Figma's desktop app shows it.
    home: {
      true: {
        item: 'max-w-none min-w-0 pe-0',
        trigger: 'px-3.5'
      }
    },
    active: {
      // The item alone paints the selected background: the trigger fades its colours, so a
      // background of its own lagged the item's and left the old tab half selected after a switch.
      true: {
        item: 'bg-panel text-surface',
        trigger: 'text-surface',
        close: 'opacity-100'
      },
      false: {
        item: 'text-muted hover:text-surface',
        trigger: 'text-muted hover:text-surface',
        close: 'opacity-0'
      }
    },
    // The desktop title bar (`src/app/shell/title-bar`) is as tall as Figma desktop's.
    titleBar: {
      true: { root: 'h-9.5' }
    }
  },
  defaultVariants: {
    active: false,
    home: false,
    titleBar: false
  }
}

export type TabBarTheme = typeof tabBarTheme
export default tabBarTheme
