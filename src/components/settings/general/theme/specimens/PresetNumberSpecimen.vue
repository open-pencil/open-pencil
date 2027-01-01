<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import PresetNumberField from '@/components/ui/input/PresetNumberField.vue'

import SpecimenGroup from './SpecimenGroup.vue'

const PRESETS = [8, 12, 16, 24] as const

const messages = useMessages('settings')
const statuses = useMessages('statuses')
</script>

<template>
  <SpecimenGroup label="preset" layout="column">
    <PresetNumberField
      :number="12"
      :presets="PRESETS"
      :min="1"
      :max="64"
      :label="messages.themeSampleLabel"
      :custom-label="statuses.custom"
      :range-message="messages.themeSampleText"
    />
  </SpecimenGroup>
  <SpecimenGroup label="custom" layout="column">
    <PresetNumberField
      :number="20"
      :presets="PRESETS"
      :min="1"
      :max="64"
      :label="messages.themeSampleLabel"
      :custom-label="statuses.custom"
      :range-message="messages.themeSampleText"
    />
  </SpecimenGroup>
  <SpecimenGroup label="disabled" layout="column">
    <PresetNumberField
      :number="20"
      :presets="PRESETS"
      :min="1"
      :max="64"
      :label="messages.themeSampleLabel"
      :custom-label="statuses.custom"
      :range-message="messages.themeSampleText"
      disabled
    />
  </SpecimenGroup>
</template>
