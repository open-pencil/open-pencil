import { shallowRef } from 'vue'

import type { MenuEntry } from '@open-pencil/vue/editor/menu-model'

import { runMenuAction } from '@/app/shell/menu/entry'

/**
 * A chosen command runs once its menu has closed and returned focus to its button, as a native
 * menu's does; run sooner, a popover it opens, such as Insert Icon's picker, would take that
 * returning focus as focus outside and close. `choose` takes the entry, and the menu content's
 * `close-auto-focus` calls `run`.
 */
export function useChosenMenuAction() {
  const chosen = shallowRef<MenuEntry | null>(null)

  function choose(entry: MenuEntry) {
    chosen.value = entry
  }

  function run() {
    const entry = chosen.value
    chosen.value = null
    if (entry) runMenuAction(entry)
  }

  return { choose, run }
}
