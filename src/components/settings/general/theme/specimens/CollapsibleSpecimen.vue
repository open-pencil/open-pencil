<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import AppButton from '@/components/ui/button/AppButton.vue'
import AppCollapsible from '@/components/ui/collapsible/AppCollapsible.vue'

import SpecimenGroup from './SpecimenGroup.vue'

const messages = useMessages('settings')
</script>

<template>
  <SpecimenGroup label="closed" layout="column">
    <AppCollapsible :label="messages.themeSampleHeading" class="w-full">
      <p class="pt-2 text-xs text-muted">{{ messages.themeSampleText }}</p>
    </AppCollapsible>
  </SpecimenGroup>
  <SpecimenGroup label="open · actions" layout="column">
    <AppCollapsible :open="true" :label="messages.themeSampleHeading" class="w-full">
      <template #actions>
        <AppButton variant="outline" size="xs">{{ messages.themeSampleAction }}</AppButton>
      </template>
      <p class="pt-2 text-xs text-muted">{{ messages.themeSampleText }}</p>
    </AppCollapsible>
  </SpecimenGroup>
</template>
