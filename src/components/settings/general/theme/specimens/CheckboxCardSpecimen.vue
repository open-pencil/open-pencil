<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import AppCheckboxCard from '@/components/ui/toggle/AppCheckboxCard.vue'

import SpecimenGroup from './SpecimenGroup.vue'

const messages = useMessages('settings')
</script>

<template>
  <SpecimenGroup label="unchecked · checked" layout="column">
    <AppCheckboxCard
      :model-value="false"
      :label="messages.themeSampleLabel"
      :description="messages.themeSampleText"
      class="w-full"
    />
    <AppCheckboxCard
      :model-value="true"
      :label="messages.themeSampleLabel"
      :description="messages.themeSampleText"
      class="w-full"
    />
  </SpecimenGroup>
  <SpecimenGroup label="icon · without description" layout="column">
    <AppCheckboxCard :model-value="true" :label="messages.themeSampleLabel" class="w-full">
      <template #icon><icon-lucide-sparkles class="size-4 shrink-0 text-muted" /></template>
    </AppCheckboxCard>
  </SpecimenGroup>
  <SpecimenGroup label="disabled" layout="column">
    <AppCheckboxCard
      :model-value="false"
      :label="messages.themeSampleLabel"
      :description="messages.themeSampleText"
      disabled
      class="w-full"
    />
  </SpecimenGroup>
</template>
