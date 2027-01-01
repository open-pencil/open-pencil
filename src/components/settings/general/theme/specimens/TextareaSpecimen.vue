<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import AppTextarea from '@/components/ui/input/AppTextarea.vue'

import SpecimenGroup from './SpecimenGroup.vue'

const messages = useMessages('settings')
</script>

<template>
  <SpecimenGroup label="filled" layout="column">
    <AppTextarea :model-value="messages.themeSampleText" :aria-label="messages.themeSampleLabel" />
  </SpecimenGroup>
  <SpecimenGroup label="placeholder" layout="column">
    <AppTextarea
      model-value=""
      :rows="2"
      :placeholder="messages.themeSampleText"
      :aria-label="messages.themeSampleLabel"
    />
  </SpecimenGroup>
  <SpecimenGroup label="disabled" layout="column">
    <AppTextarea
      :model-value="messages.themeSampleText"
      :rows="2"
      disabled
      :aria-label="messages.themeSampleLabel"
    />
  </SpecimenGroup>
</template>
