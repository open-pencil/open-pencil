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
import { menuItem, useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'
import PanelField from '@/components/ui/panel/PanelField.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'

/**
 * One slot of a selected code component, laid out as an instance's slot property is: how many
 * layers are its content, a button that adds a frame to it, and its content actions.
 */
const { name, itemCount } = defineProps<{ name: string; itemCount: number }>()
const emit = defineEmits<{ add: []; selectLayers: []; deleteContents: [] }>()
const panels = useMessages('panels')
const code = useMessages('code')
const menu = useMenuUI({ content: 'min-w-40' })
const item = menuItem({ justify: 'start' })
</script>

<template>
  <PanelFieldGroup :label="name">
    <div class="flex items-center gap-1" :data-property="`code-slot-${name}`">
      <PanelField class="flex-1">
        <template #leading>
          <icon-lucide-square-dashed class="size-3.5 text-slot" />
        </template>
        <span class="truncate" :class="itemCount > 0 ? 'text-surface' : 'text-muted'">
          {{ panels.slotItemCount(itemCount) }}
        </span>
      </PanelField>
      <IconButton
        :label="code.componentAddSlotFrame"
        :data-test-id="`code-slot-add-${name}`"
        @click="emit('add')"
      >
        <icon-lucide-plus class="size-3.5" />
      </IconButton>
      <AppDropdownMenuRoot>
        <DropdownMenuTrigger as-child>
          <IconButton :label="panels.slotActions({ name })">
            <icon-lucide-ellipsis class="size-3.5" />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuPortal>
          <DropdownMenuContent side="bottom" align="end" :side-offset="4" :class="menu.content">
            <MenuScrollArea>
              <DropdownMenuItem
                :class="item"
                :disabled="itemCount === 0"
                @select="emit('selectLayers')"
              >
                <icon-lucide-mouse-pointer-2 :class="menu.icon" />
                {{ panels.selectLayers }}
              </DropdownMenuItem>
              <DropdownMenuItem
                :class="item"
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
  </PanelFieldGroup>
</template>
