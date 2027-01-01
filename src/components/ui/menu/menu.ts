import type { MaybeRefOrGetter } from 'vue'

import { defineComponentUI, type ThemeVariants } from '@/components/ui/theming'
import type { ComponentUI } from '@/components/ui/types'
import menuTheme from '@/theme/menu/index'

const useThemedMenu = defineComponentUI('menu', menuTheme)

export type MenuUI = ComponentUI<typeof menuTheme>
export type MenuVariants = ThemeVariants<typeof menuTheme>

/** The classes of a menu's parts, for Reka's menu components. */
export function useMenuUI(
  ui?: MaybeRefOrGetter<MenuUI | undefined>,
  variants?: MaybeRefOrGetter<MenuVariants | undefined>
) {
  return useThemedMenu({ ui, variants }).classes
}

/** A menu whose items leave room for a check before the label, which items without one line up with. */
export function useMenuCheckItemUI() {
  return useMenuUI({ item: 'relative ps-7' }, { justify: 'start' })
}
