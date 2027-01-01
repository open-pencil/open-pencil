<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import AppInput from '@/components/ui/input/AppInput.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'

import SpecimenGroup from './SpecimenGroup.vue'

const messages = useMessages('settings')
const panels = useMessages('panels')
</script>

<template>
  <SpecimenGroup label="label">
    <PanelFieldGroup :label="panels.width" class="w-36">
      <AppInput model-value="240" tone="panel" size="xs" :aria-label="panels.width" />
    </PanelFieldGroup>
    <PanelFieldGroup :label="panels.height" class="w-36">
      <AppInput model-value="160" tone="panel" size="xs" :aria-label="panels.height" />
    </PanelFieldGroup>
  </SpecimenGroup>
  <SpecimenGroup label="without label · several fields">
    <PanelFieldGroup class="w-36">
      <AppInput
        :model-value="messages.themeSampleValue"
        tone="panel"
        size="xs"
        :aria-label="messages.themeSampleLabel"
      />
      <AppInput
        :model-value="messages.themeSampleValue"
        tone="panel"
        size="xs"
        :aria-label="messages.themeSampleLabel"
      />
    </PanelFieldGroup>
  </SpecimenGroup>
</template>
