<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import AppProgress from '@/components/ui/feedback/AppProgress.vue'
import type { ProgressTone } from '@/components/ui/feedback/progress'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

const messages = useMessages('settings')
const tones = variantValues<ProgressTone>(THEMED_COMPONENTS.progress, 'tone')
</script>

<template>
  <!-- `current` follows the text colour of what it sits on, so it is shown on a coloured line. -->
  <SpecimenGroup v-for="tone in tones" :key="tone" :label="`tone: ${tone}`" layout="column">
    <div class="flex w-64 flex-col gap-3 text-primary">
      <AppProgress :tone="tone" :amount="{ value: 2, max: 5 }" :label="messages.themeSampleValue" />
      <AppProgress :tone="tone" :amount="{}" :aria-label="messages.themeSampleLabel" />
    </div>
  </SpecimenGroup>
</template>
