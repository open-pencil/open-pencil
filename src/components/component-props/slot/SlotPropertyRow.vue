<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuTrigger
} from 'reka-ui'

import type { SlotInstanceOption, SlotLimit } from '@open-pencil/vue/controls/slots'
import { useMessages } from '@open-pencil/vue/i18n'

import IconButton from '@/components/ui/button/IconButton.vue'
import AppDropdownMenuRoot from '@/components/ui/menu/AppDropdownMenuRoot.vue'
import { useMenuUI } from '@/components/ui/menu/menu'
import MenuScrollArea from '@/components/ui/menu/MenuScrollArea.vue'
import PanelField from '@/components/ui/panel/PanelField.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'

import AddInstancesPopover from './AddInstancesPopover.vue'
import SlotLimitsPopover from './SlotLimitsPopover.vue'

/** One slot property of a selected instance: its state, limits, and content actions. */
const {
  name,
  modified,
  itemCount,
  limits = [],
  options,
  preferredOnly = false,
  canSelectLayers = true
} = defineProps<{
  name: string
  /** Whether the instance owns this slot's content instead of following its component. */
  modified: boolean
  itemCount: number
  limits?: SlotLimit[]
  options: SlotInstanceOption[]
  preferredOnly?: boolean
  /** Off where the instance's layers cannot be selected, such as a preview's. */
  canSelectLayers?: boolean
}>()
const emit = defineEmits<{
  add: [id: string]
  reset: []
  deleteContents: []
  selectLayers: []
}>()
defineSlots<{ thumbnail?(props: { id: string }): unknown }>()
const panels = useMessages('panels')
const menu = useMenuUI({ content: 'min-w-40' })
const itemMenu = useMenuUI(undefined, { justify: 'start' })
</script>

<template>
  <PanelFieldGroup :label="name">
    <div class="flex items-center gap-1" :data-property="`slot-${name}`">
      <PanelField class="flex-1" :data-modified="modified || undefined">
        <template #leading>
          <icon-lucide-square-dashed class="size-3.5 text-slot" />
        </template>
        <span class="truncate" :class="modified ? 'text-surface' : 'text-muted'">
          {{ modified ? panels.slotModified : panels.slotDefault }}
        </span>
        <span class="ms-auto shrink-0 text-muted">
          {{ panels.slotItemCount(itemCount) }}
        </span>
      </PanelField>
      <AddInstancesPopover
        :options="options"
        :preferred-only="preferredOnly"
        @add="emit('add', $event)"
      >
        <template v-if="$slots.thumbnail" #thumbnail="{ id }">
          <slot name="thumbnail" :id="id" />
        </template>
      </AddInstancesPopover>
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
                :class="itemMenu.item"
                :disabled="!modified"
                @select="emit('reset')"
              >
                <icon-lucide-rotate-ccw :class="menu.icon" />
                {{ panels.resetSlot }}
              </DropdownMenuItem>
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
    <div v-if="limits.length" class="flex">
      <SlotLimitsPopover
        :limits="limits"
        :can-select-layers="canSelectLayers"
        @select-layers="emit('selectLayers')"
      />
    </div>
  </PanelFieldGroup>
</template>
