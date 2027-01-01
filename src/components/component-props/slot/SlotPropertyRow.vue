<script setup lang="ts">
import { DropdownMenuItem } from 'reka-ui'

import type { SlotInstanceOption, SlotLimit } from '@open-pencil/vue/controls/slots'
import { useMessages } from '@open-pencil/vue/i18n'

import AddInstancesPopover from './AddInstancesPopover.vue'
import SlotLimitsPopover from './SlotLimitsPopover.vue'
import SlotRow from './SlotRow.vue'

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
</script>

<template>
  <SlotRow
    :name="name"
    :property="`slot-${name}`"
    :item-count="itemCount"
    :modified="modified"
    @delete-contents="emit('deleteContents')"
  >
    <span class="truncate" :class="modified ? 'text-surface' : 'text-muted'">
      {{ modified ? panels.slotModified : panels.slotDefault }}
    </span>
    <span class="ms-auto shrink-0 text-muted">
      {{ panels.slotItemCount(itemCount) }}
    </span>
    <template #add>
      <AddInstancesPopover
        :options="options"
        :preferred-only="preferredOnly"
        @add="emit('add', $event)"
      >
        <template v-if="$slots.thumbnail" #thumbnail="{ id }">
          <slot name="thumbnail" :id="id" />
        </template>
      </AddInstancesPopover>
    </template>
    <template #actions="{ item, icon }">
      <DropdownMenuItem :class="item" :disabled="!modified" @select="emit('reset')">
        <icon-lucide-rotate-ccw :class="icon" />
        {{ panels.resetSlot }}
      </DropdownMenuItem>
    </template>
    <template v-if="limits.length" #footer>
      <div class="flex">
        <SlotLimitsPopover
          :limits="limits"
          :can-select-layers="canSelectLayers"
          @select-layers="emit('selectLayers')"
        />
      </div>
    </template>
  </SlotRow>
</template>
