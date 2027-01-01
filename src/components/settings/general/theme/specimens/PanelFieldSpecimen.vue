<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import BindingTrigger from '@/components/ui/binding/BindingTrigger.vue'
import PanelField from '@/components/ui/panel/PanelField.vue'

import SpecimenGroup from './SpecimenGroup.vue'

const messages = useMessages('settings')
</script>

<template>
  <SpecimenGroup label="leading: false · trailing: false">
    <PanelField class="w-36">{{ messages.themeSampleValue }}</PanelField>
  </SpecimenGroup>
  <SpecimenGroup label="leading: true">
    <PanelField class="w-36">
      <template #leading><icon-lucide-scaling class="size-3" /></template>
      {{ messages.themeSampleValue }}
    </PanelField>
  </SpecimenGroup>
  <SpecimenGroup label="trailing: true">
    <PanelField class="w-36">
      {{ messages.themeSampleValue }}
      <template #trailing><BindingTrigger :label="messages.themeSampleAction" /></template>
    </PanelField>
  </SpecimenGroup>
  <SpecimenGroup label="leading: true · trailing: true">
    <PanelField class="w-36">
      <template #leading><icon-lucide-scaling class="size-3" /></template>
      {{ messages.themeSampleValue }}
      <template #trailing><BindingTrigger :label="messages.themeSampleAction" /></template>
    </PanelField>
  </SpecimenGroup>
</template>
