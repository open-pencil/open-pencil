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
import { computed, ref, useTemplateRef } from 'vue'
import IconChevronRight from '~icons/lucide/chevron-right'

import { useMessages } from '@open-pencil/vue/i18n'

import { useAppMenu } from '@/app/shell/menu/app-menu'
import AppMenuItems from '@/components/shell/AppMenuItems.vue'
import { useChosenMenuAction } from '@/components/shell/useChosenMenuAction'
import { useMainMenuKeys } from '@/components/shell/useMainMenuKeys'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppMenubarRoot from '@/components/ui/menu/AppMenubarRoot.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'

/**
 * The app's menus behind one button at the start of the tab bar, for a title bar that has no room
 * for the window's own menu bar (`menusInTabBar` in `src/app/shell/title-bar`). Each top menu is a
 * submenu, as in Chrome's and Zed's main menus. F10, Alt+F, and Alt on its own reach it from the
 * keyboard (`useMainMenuKeys`).
 */
const MAIN_MENU = 'main'

const t = useMessages('menu')
const { topMenus } = useAppMenu()
const menuCls = useMenuUI({ content: 'min-w-44' })
const { choose, run } = useChosenMenuAction()
const openMenu = ref('')
const iconButton = useTemplateRef('button')
const button = computed(() => iconButton.value?.element ?? null)
const { focusFirstItem, returnFocusOnClose, forgetFocus, leaveButton } = useMainMenuKeys(
  openMenu,
  MAIN_MENU,
  button
)

function closed(event: Event) {
  returnFocusOnClose(event)
  run()
}
</script>

<template>
  <AppMenubarRoot v-model="openMenu" data-tauri-drag-region="false">
    <MenubarMenu :value="MAIN_MENU">
      <MenubarTrigger as-child>
        <IconButton
          ref="button"
          :label="t.mainMenu"
          data-test-id="titlebar-main-menu"
          @keydown.escape="leaveButton"
        >
          <icon-lucide-menu class="size-4" />
        </IconButton>
      </MenubarTrigger>
      <MenubarPortal>
        <MenubarContent
          :side-offset="4"
          align="start"
          :class="menuCls.content"
          @open-auto-focus="focusFirstItem"
          @close-auto-focus="closed"
          @interact-outside="forgetFocus"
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
