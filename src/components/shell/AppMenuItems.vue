<script setup lang="ts">
import {
  MenubarCheckboxItem,
  MenubarItem,
  MenubarItemIndicator,
  MenubarPortal,
  MenubarSeparator,
  MenubarSub,
  MenubarSubContent,
  MenubarSubTrigger
} from 'reka-ui'
import IconChevronRight from '~icons/lucide/chevron-right'

import type { MenuEntry } from '@open-pencil/vue/editor/menu-model'

import {
  hasMenuSubItems,
  isMenuCheckbox,
  isMenuSeparator,
  menuChecked,
  menuDisabled,
  menuLabel,
  menuShortcut,
  menuSubItems,
  updateMenuChecked
} from '@/app/shell/menu/entry'
import AppShortcutText from '@/components/ui/menu/AppShortcutText.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'

/**
 * The entries of one app menu inside a Reka menubar: the browser's menubar and the desktop tab
 * bar's main menu. A chosen command goes to the parent, which runs it once the menu has closed.
 */
defineProps<{ items: MenuEntry[] }>()

const emit = defineEmits<{ choose: [entry: MenuEntry] }>()

const menuCls = useMenuUI()
const subMenuCls = useMenuUI({ content: 'min-w-44' })
</script>

<template>
  <template v-for="(item, i) in items" :key="i">
    <MenubarSeparator v-if="isMenuSeparator(item)" :class="menuCls.separator" />
    <MenubarSub v-else-if="hasMenuSubItems(item)">
      <MenubarSubTrigger :class="menuCls.item" :disabled="menuDisabled(item)">
        <span class="flex-1">{{ menuLabel(item) }}</span>
        <IconChevronRight data-direction="reading" class="size-3 text-muted" />
      </MenubarSubTrigger>
      <MenubarPortal>
        <MenubarSubContent :side-offset="4" :class="subMenuCls.content">
          <MenuScrollArea>
            <AppMenuItems :items="menuSubItems(item)" @choose="emit('choose', $event)" />
          </MenuScrollArea>
        </MenubarSubContent>
      </MenubarPortal>
    </MenubarSub>
    <MenubarCheckboxItem
      v-else-if="isMenuCheckbox(item)"
      :model-value="menuChecked(item)"
      :class="menuCls.item"
      @update:model-value="updateMenuChecked(item, $event as boolean)"
    >
      <span class="flex-1">{{ menuLabel(item) }}</span>
      <MenubarItemIndicator class="text-surface">
        <icon-lucide-check class="size-3.5" />
      </MenubarItemIndicator>
    </MenubarCheckboxItem>
    <MenubarItem
      v-else
      :class="menuCls.item"
      :disabled="menuDisabled(item)"
      @select="emit('choose', item)"
    >
      <span class="flex-1">{{ menuLabel(item) }}</span>
      <AppShortcutText v-if="menuShortcut(item)">{{ menuShortcut(item) }}</AppShortcutText>
    </MenubarItem>
  </template>
</template>
