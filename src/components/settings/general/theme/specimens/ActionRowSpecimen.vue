<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import AppActionRow from '@/components/ui/list/AppActionRow.vue'

import SpecimenGroup from './SpecimenGroup.vue'

const messages = useMessages('settings')
</script>

<template>
  <SpecimenGroup label="leading · description · trailing" layout="column">
    <AppActionRow>
      <template #leading><icon-lucide-file class="size-4" /></template>
      {{ messages.themeSampleLabel }}
      <template #description>{{ messages.themeSampleText }}</template>
      <template #trailing
        ><icon-lucide-chevron-right data-direction="reading" class="size-3.5"
      /></template>
    </AppActionRow>
  </SpecimenGroup>
  <SpecimenGroup label="label only" layout="column">
    <AppActionRow>{{ messages.themeSampleLabel }}</AppActionRow>
  </SpecimenGroup>
  <SpecimenGroup label="disabled" layout="column">
    <AppActionRow disabled>
      <template #leading><icon-lucide-file class="size-4" /></template>
      {{ messages.themeSampleLabel }}
      <template #description>{{ messages.themeSampleText }}</template>
    </AppActionRow>
  </SpecimenGroup>
</template>
