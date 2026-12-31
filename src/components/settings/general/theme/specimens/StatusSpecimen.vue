<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import AppStatus from '@/components/ui/feedback/AppStatus.vue'
import { useStatusUI } from '@/components/ui/feedback/status'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'
import type { StatusTone } from '@/theme/feedback/status'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

const messages = useMessages('settings')
const tones = variantValues<StatusTone>(THEMED_COMPONENTS.status, 'tone').map((tone) => ({
  tone,
  classes: useStatusUI({ variants: { tone } }).classes
}))
</script>

<template>
  <SpecimenGroup label="tone · indicator">
    <AppStatus v-for="{ tone } in tones" :key="tone" :tone="tone">{{ tone }}</AppStatus>
  </SpecimenGroup>
  <SpecimenGroup label="tone · text" layout="column">
    <p v-for="{ tone, classes } in tones" :key="tone" :class="classes.text">
      {{ tone }} · {{ messages.themeSampleText }}
    </p>
  </SpecimenGroup>
</template>
