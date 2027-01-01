<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import { useTooltipUI } from '@/components/ui/overlay/tooltip'

import SpecimenGroup from './SpecimenGroup.vue'

const messages = useMessages('settings')
const tooltip = useTooltipUI()
</script>

<template>
  <SpecimenGroup label="short">
    <div :class="tooltip.content">{{ messages.themeSampleLabel }}</div>
  </SpecimenGroup>
  <SpecimenGroup label="long">
    <div :class="tooltip.content">
      {{ messages.themeSampleText }} {{ messages.themeSampleText }} {{ messages.themeSampleText }}
    </div>
  </SpecimenGroup>
</template>
