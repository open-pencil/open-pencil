<script setup lang="ts">
import { alertTheme } from '@open-pencil/theme'
import { useMessages } from '@open-pencil/vue/i18n'

import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

const messages = useMessages('settings')
const tones = variantValues<'info' | 'success' | 'warning' | 'error'>(alertTheme, 'tone')
</script>

<template>
  <SpecimenGroup label="tone" layout="column">
    <AppAlert
      v-for="tone in tones"
      :key="tone"
      :tone="tone"
      :heading="messages.themeSampleHeading"
      :description="messages.themeSampleText"
      class="w-full"
    />
  </SpecimenGroup>
  <SpecimenGroup label="with actions" layout="column">
    <AppAlert tone="warning" :heading="messages.themeSampleHeading" class="w-full">
      <template #actions
        ><AppButton variant="outline" size="xs">{{
          messages.themeSampleAction
        }}</AppButton></template
      >
    </AppAlert>
  </SpecimenGroup>
</template>
