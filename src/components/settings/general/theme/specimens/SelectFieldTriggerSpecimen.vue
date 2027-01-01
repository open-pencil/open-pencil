<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import PanelField from '@/components/ui/panel/PanelField.vue'
import AppSelectRoot from '@/components/ui/select/AppSelectRoot.vue'
import SelectFieldTrigger from '@/components/ui/select/SelectFieldTrigger.vue'

import SpecimenGroup from './SpecimenGroup.vue'

/** A field's menu button inside a select root that is never given a list, so it opens nothing. */
const messages = useMessages('settings')
const panels = useMessages('panels')
</script>

<template>
  <SpecimenGroup label="labelled">
    <AppSelectRoot>
      <SelectFieldTrigger :label="messages.themeSampleLabel" />
    </AppSelectRoot>
    <AppSelectRoot>
      <SelectFieldTrigger :label="messages.themeSampleLabel" :text="messages.themeSampleValue" />
    </AppSelectRoot>
  </SpecimenGroup>
  <SpecimenGroup label="in a field">
    <AppSelectRoot>
      <PanelField class="w-40">
        <template #leading><icon-lucide-move-horizontal class="size-3" /></template>
        240
        <template #trailing>
          <SelectFieldTrigger :label="panels.width" />
        </template>
      </PanelField>
    </AppSelectRoot>
    <AppSelectRoot>
      <PanelField class="w-40">
        <template #leading><icon-lucide-move-vertical class="size-3" /></template>
        160
        <template #trailing>
          <SelectFieldTrigger :label="panels.height" :text="messages.themeSampleValue" />
        </template>
      </PanelField>
    </AppSelectRoot>
  </SpecimenGroup>
</template>
