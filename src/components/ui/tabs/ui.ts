import { tv } from 'tailwind-variants'

import type { ComponentUI } from '@/components/ui/types'
import tabsTheme from '@/theme/tabs/index'

export const tabs = tv(tabsTheme)

export type TabsUI = ComponentUI<typeof tabsTheme>
