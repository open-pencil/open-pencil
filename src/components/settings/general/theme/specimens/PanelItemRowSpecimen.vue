<script setup lang="ts">
import type { Fill } from '@open-pencil/scene-graph'
import { useMessages } from '@open-pencil/vue/i18n'

import IconButton from '@/components/ui/button/IconButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import FillSwatchTrigger from '@/components/ui/paint/FillSwatchTrigger.vue'
import PanelItemRow from '@/components/ui/panel/PanelItemRow.vue'

import SpecimenGroup from './SpecimenGroup.vue'

const FILL: Fill = {
  type: 'SOLID',
  color: { r: 0.39, g: 0.4, b: 0.95, a: 1 },
  opacity: 1,
  visible: true
}

const messages = useMessages('settings')
const panels = useMessages('panels')
</script>

<template>
  <SpecimenGroup label="content · rail" layout="column">
    <PanelItemRow class="w-64">
      <FillSwatchTrigger :fill="FILL" :label="panels.fill" />
      <AppInput model-value="6366F2" tone="panel" size="xs" :aria-label="panels.fill" />
      <template #rail="{ removeClass }">
        <IconButton :label="panels.layerVisibility"
          ><icon-lucide-eye class="size-3.5"
        /></IconButton>
        <IconButton :label="panels.removeFill" :class="removeClass"
          ><icon-lucide-minus class="size-3.5"
        /></IconButton>
      </template>
    </PanelItemRow>
  </SpecimenGroup>
  <SpecimenGroup label="details" layout="column">
    <PanelItemRow class="w-64">
      <FillSwatchTrigger :fill="FILL" :label="panels.fill" />
      <span class="text-2xs">{{ messages.themeSampleLabel }}</span>
      <template #rail="{ removeClass }">
        <IconButton :label="panels.removeFill" :class="removeClass"
          ><icon-lucide-minus class="size-3.5"
        /></IconButton>
      </template>
      <template #details>
        <p class="text-2xs text-muted">{{ messages.themeSampleText }}</p>
      </template>
    </PanelItemRow>
  </SpecimenGroup>
</template>
