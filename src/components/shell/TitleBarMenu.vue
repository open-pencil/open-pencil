<script setup lang="ts">
import {
  MenubarContent,
  MenubarMenu,
  MenubarPortal,
  MenubarSub,
  MenubarSubContent,
  MenubarSubTrigger,
  MenubarTrigger
} from 'reka-ui'
import IconChevronRight from '~icons/lucide/chevron-right'

import { useMessages } from '@open-pencil/vue/i18n'

import { useAppMenu } from '@/app/shell/menu/app-menu'
import AppMenuItems from '@/components/shell/AppMenuItems.vue'
import { useChosenMenuAction } from '@/components/shell/useChosenMenuAction'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppMenubarRoot from '@/components/ui/menu/AppMenubarRoot.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'

/**
 * The app's menus behind one button at the start of the tab bar, for a title bar that has no room
 * for the window's own menu bar (`menusInTabBar` in `src/app/shell/title-bar`). Each top menu is a
 * submenu, as in Chrome's and Zed's main menus.
 */
const t = useMessages('menu')
const { topMenus } = useAppMenu()
const menuCls = useMenuUI({ content: 'min-w-44' })
const { choose, run } = useChosenMenuAction()
</script>

<template>
  <AppMenubarRoot data-tauri-drag-region="false">
    <MenubarMenu value="main">
      <MenubarTrigger as-child>
        <IconButton :label="t.mainMenu" data-test-id="titlebar-main-menu">
          <icon-lucide-menu class="size-4" />
        </IconButton>
      </MenubarTrigger>
      <MenubarPortal>
        <MenubarContent
          :side-offset="4"
          align="start"
          :class="menuCls.content"
          @close-auto-focus="run"
        >
          <MenuScrollArea>
            <MenubarSub v-for="menu in topMenus" :key="menu.label">
              <MenubarSubTrigger :class="menuCls.item">
                <span class="flex-1">{{ menu.label }}</span>
                <IconChevronRight data-direction="reading" class="size-3 text-muted" />
              </MenubarSubTrigger>
              <MenubarPortal>
                <MenubarSubContent :side-offset="4" :class="menuCls.content">
                  <MenuScrollArea>
                    <AppMenuItems :items="menu.items" @choose="choose" />
                  </MenuScrollArea>
                </MenubarSubContent>
              </MenubarPortal>
            </MenubarSub>
          </MenuScrollArea>
        </MenubarContent>
      </MenubarPortal>
    </MenubarMenu>
  </AppMenubarRoot>
</template>
