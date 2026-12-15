<script setup lang="ts">
import { ref } from 'vue'

import type { ListingRoleControl } from '@open-pencil/vue/controls/behaviour'

import BehaviourListingSection from '../BehaviourListingSection.vue'

/** A label in a dropdown menu's content and an item in a select's viewport. */
const menuLabel = ref<ListingRoleControl>({ nodeId: 'label', kind: 'dropdownMenu', role: 'label' })
const selectItem = ref<ListingRoleControl>({ nodeId: 'apple', kind: 'select', role: 'item' })
const log = ref<string[]>([])
</script>

<template>
  <div class="flex items-start gap-6">
    <div
      v-for="listing in [menuLabel, selectItem]"
      :key="listing.nodeId"
      class="w-60 overflow-hidden rounded-lg border border-border bg-panel"
    >
      <BehaviourListingSection
        :listing="listing"
        @set-role="
          (role) => {
            listing.role = role
            log = [`${listing.nodeId} → ${role}`, ...log].slice(0, 4)
          }
        "
      />
    </div>
    <ul class="text-xs text-muted" aria-label="Events">
      <li v-for="entry in log" :key="entry">{{ entry }}</li>
    </ul>
  </div>
</template>
