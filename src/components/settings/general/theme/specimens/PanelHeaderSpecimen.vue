<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import IconButton from '@/components/ui/button/IconButton.vue'
import PanelHeader from '@/components/ui/panel/PanelHeader.vue'

import SpecimenGroup from './SpecimenGroup.vue'

const messages = useMessages('settings')
const panels = useMessages('panels')
</script>

<template>
  <SpecimenGroup label="component: false" layout="column">
    <PanelHeader class="w-64">{{ panels.design }}</PanelHeader>
  </SpecimenGroup>
  <SpecimenGroup label="component: true" layout="column">
    <PanelHeader component class="w-64">
      <template #icon><icon-lucide-component class="size-3.5" /></template>
      {{ panels.component }}
    </PanelHeader>
  </SpecimenGroup>
  <SpecimenGroup label="icon · actions" layout="column">
    <PanelHeader class="w-64">
      <template #icon><icon-lucide-frame class="size-3.5" /></template>
      {{ messages.themeSampleHeading }}
      <template #actions>
        <IconButton :label="messages.themeSampleAction"
          ><icon-lucide-plus class="size-3.5"
        /></IconButton>
        <IconButton :label="messages.themeSampleAction"
          ><icon-lucide-ellipsis class="size-3.5"
        /></IconButton>
      </template>
    </PanelHeader>
  </SpecimenGroup>
</template>
