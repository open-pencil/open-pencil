<script setup lang="ts" generic="K extends PropertyListKey">
import { computed } from 'vue'

import { providePropertyList } from '#vue/primitives/PropertyList/context'

import type {
  PropertyListActions,
  PropertyListIdentity,
  PropertyListItemFor,
  PropertyListKey,
  PropertyListChange,
  PropertyListRootProps,
  PropertyListRootSlots
} from './types'

const {
  propKey,
  items: itemsProp,
  mixed = false,
  disabled: disabledProp = false,
  getKey
} = defineProps<PropertyListRootProps<K>>()
const emit = defineEmits<{
  add: [item: PropertyListItemFor<K>]
  remove: [index: number]
  update: [
    index: number,
    item: PropertyListItemFor<K>,
    prepare?: (
      current: PropertyListItemFor<K>,
      replacement: PropertyListItemFor<K>
    ) => PropertyListItemFor<K>
  ]
  patch: [index: number, changes: PropertyListChange<K>]
  toggleVisibility: [index: number]
  reorder: [fromIndex: number, toIndex: number]
}>()
defineSlots<PropertyListRootSlots<K>>()

const items = computed(() => itemsProp)
const isMixed = computed(() => mixed)
const disabled = computed(() => disabledProp)

function keyOf(item: PropertyListItemFor<K>, index: number): PropertyListIdentity {
  return getKey?.(item, index) ?? index
}

const actions: PropertyListActions<K> = {
  add: (item) => {
    if (!disabled.value) emit('add', item)
  },
  remove: (index) => {
    if (!disabled.value) emit('remove', index)
  },
  update: (index, item, prepare) => {
    if (!disabled.value) emit('update', index, item, prepare)
  },
  patch: (index, changes) => {
    if (!disabled.value) emit('patch', index, changes)
  },
  toggleVisibility: (index) => {
    if (!disabled.value) emit('toggleVisibility', index)
  },
  reorder: (fromIndex, toIndex) => {
    if (!disabled.value) emit('reorder', fromIndex, toIndex)
  }
}

providePropertyList({ propKey, items, isMixed, disabled, keyOf, actions })
</script>

<template>
  <slot
    :items="items"
    :is-mixed="isMixed"
    :disabled="disabled"
    :key-of="keyOf"
    :actions="actions"
  />
</template>
