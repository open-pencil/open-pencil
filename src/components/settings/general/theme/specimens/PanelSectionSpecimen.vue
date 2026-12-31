<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import IconButton from '@/components/ui/button/IconButton.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import SpecimenGroup from './SpecimenGroup.vue'

const messages = useMessages('settings')
</script>

<template>
  <SpecimenGroup label="open · actions" layout="column">
    <PanelSection :label="messages.themeSampleHeading" class="w-64">
      <template #actions>
        <IconButton :label="messages.themeSampleAction"
          ><icon-lucide-plus class="size-3.5"
        /></IconButton>
      </template>
      <p class="text-2xs text-muted">{{ messages.themeSampleText }}</p>
    </PanelSection>
  </SpecimenGroup>
  <SpecimenGroup label="closed" layout="column">
    <PanelSection :label="messages.themeSampleHeading" :default-open="false" class="w-64">
      <p class="text-2xs text-muted">{{ messages.themeSampleText }}</p>
    </PanelSection>
  </SpecimenGroup>
  <SpecimenGroup label="empty" layout="column">
    <PanelSection :label="messages.themeSampleHeading" empty class="w-64">
      <template #emptyAction>
        <IconButton :label="messages.themeSampleAction"
          ><icon-lucide-plus class="size-3.5"
        /></IconButton>
      </template>
    </PanelSection>
  </SpecimenGroup>
</template>
