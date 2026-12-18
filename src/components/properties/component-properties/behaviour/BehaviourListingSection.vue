<script setup lang="ts">
import { computed } from 'vue'

import { LISTING_PARTS, type ListingPart } from '@open-pencil/scene-graph/behaviours'
import type { ListingRoleControl } from '@open-pencil/vue/controls/behaviour'
import { useMessages } from '@open-pencil/vue/i18n'

import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import { useBehaviourLabels } from './labels'

/**
 * What the selected layer is in its dropdown menu's or select's listing: an item, or a group,
 * label, or separator, which preview and code export never offer as a choice.
 */
const { listing } = defineProps<{ listing: ListingRoleControl }>()
const emit = defineEmits<{ setRole: [role: ListingPart | 'item'] }>()
const behaviourMessages = useMessages('panels/behaviours')
const labels = useBehaviourLabels()

const ROLES = ['item', ...LISTING_PARTS] as const
const options = computed(() =>
  ROLES.map((role) => ({ value: role, label: labels.value.listingRole(role) }))
)
const kind = computed(() => labels.value.kind(listing.kind).label)
</script>

<template>
  <PanelSection :label="behaviourMessages.behaviour">
    <div class="flex flex-col gap-2" data-property="behaviour-listing">
      <div class="flex items-center gap-1.5 text-xs text-surface">
        <icon-lucide-mouse-pointer-click class="size-3.5 shrink-0 text-component" />
        <span class="min-w-0 flex-1 truncate font-medium">{{ kind }}</span>
      </div>
      <PanelFieldGroup :label="behaviourMessages.listingRole">
        <AppSelect
          :label="behaviourMessages.listingRole"
          :model-value="listing.role"
          :options="options"
          data-property="behaviour-listing-role"
          @update:model-value="emit('setRole', $event)"
        />
      </PanelFieldGroup>
      <p class="text-2xs leading-4 text-muted">{{ behaviourMessages.listingRoleHint }}</p>
    </div>
  </PanelSection>
</template>
