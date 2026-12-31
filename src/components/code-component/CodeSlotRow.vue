<script setup lang="ts">
import { DropdownMenuItem } from 'reka-ui'

import { useMessages } from '@open-pencil/vue/i18n'

import SlotRow from '@/components/component-props/slot/SlotRow.vue'
import IconButton from '@/components/ui/button/IconButton.vue'

/** One slot of a selected code component: how many layers are its content, and its actions. */
const { name, itemCount } = defineProps<{ name: string; itemCount: number }>()
const emit = defineEmits<{ add: []; selectLayers: []; deleteContents: [] }>()
const panels = useMessages('panels')
const code = useMessages('code')
</script>

<template>
  <SlotRow
    :name="name"
    :property="`code-slot-${name}`"
    :item-count="itemCount"
    @delete-contents="emit('deleteContents')"
  >
    <span class="truncate" :class="itemCount > 0 ? 'text-surface' : 'text-muted'">
      {{ panels.slotItemCount(itemCount) }}
    </span>
    <template #add>
      <IconButton
        :label="code.componentAddSlotFrame"
        :data-test-id="`code-slot-add-${name}`"
        @click="emit('add')"
      >
        <icon-lucide-plus class="size-3.5" />
      </IconButton>
    </template>
    <template #actions="{ item, icon }">
      <DropdownMenuItem :class="item" :disabled="itemCount === 0" @select="emit('selectLayers')">
        <icon-lucide-mouse-pointer-2 :class="icon" />
        {{ panels.selectLayers }}
      </DropdownMenuItem>
    </template>
  </SlotRow>
</template>
