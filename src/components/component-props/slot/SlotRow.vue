<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuTrigger
} from 'reka-ui'

import { useMessages } from '@open-pencil/vue/i18n'

import IconButton from '@/components/ui/button/IconButton.vue'
import AppDropdownMenuRoot from '@/components/ui/menu/AppDropdownMenuRoot.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'
import PanelField from '@/components/ui/panel/PanelField.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'

/**
 * One slot of a component, whatever draws it: what the slot says of its content, a button that
 * adds to it, and its actions, the last of which deletes the content.
 */
const {
  name,
  property,
  itemCount,
  modified = false
} = defineProps<{
  name: string
  /** What names the row in the page, as `data-property`. */
  property: string
  /** How many layers are its content. */
  itemCount: number
  /** Whether the content is not what the component itself gives the slot. */
  modified?: boolean
}>()
const emit = defineEmits<{ deleteContents: [] }>()
defineSlots<{
  /** What the field says of the content. */
  default(): unknown
  /** The button that adds to the slot. */
  add(): unknown
  /** The actions before Delete contents, each with the classes the menu gives its items. */
  actions(props: { item: string; icon: string }): unknown
  /** What goes under the row. */
  footer?(): unknown
}>()
const panels = useMessages('panels')
const menu = useMenuUI({ content: 'min-w-40' })
const itemMenu = useMenuUI(undefined, { justify: 'start' })
</script>

<template>
  <PanelFieldGroup :label="name">
    <div class="flex items-center gap-1" :data-property="property">
      <PanelField class="flex-1" :data-modified="modified || undefined">
        <template #leading>
          <icon-lucide-square-dashed class="size-3.5 text-slot" />
        </template>
        <slot />
      </PanelField>
      <slot name="add" />
      <AppDropdownMenuRoot>
        <DropdownMenuTrigger as-child>
          <IconButton :label="panels.slotActions({ name })">
            <icon-lucide-ellipsis class="size-3.5" />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent side="bottom" align="end" :side-offset="4" :class="menu.content">
            <MenuScrollArea>
              <slot name="actions" :item="itemMenu.item" :icon="menu.icon" />
              <DropdownMenuItem
                :class="itemMenu.item"
                :disabled="itemCount === 0"
                @select="emit('deleteContents')"
              >
                <icon-lucide-trash-2 :class="menu.icon" />
                {{ panels.deleteSlotContents }}
              </DropdownMenuItem>
            </MenuScrollArea>
          </DropdownMenuContent>
        </DropdownMenuPortal>
      </AppDropdownMenuRoot>
    </div>
    <slot name="footer" />
  </PanelFieldGroup>
</template>
