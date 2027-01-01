<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import AppBanner from '@/components/ui/feedback/AppBanner.vue'

import SpecimenGroup from './SpecimenGroup.vue'

const messages = useMessages('settings')
</script>

<template>
  <SpecimenGroup label="content" layout="column">
    <AppBanner class="w-full">{{ messages.themeSampleText }}</AppBanner>
  </SpecimenGroup>
  <SpecimenGroup label="action" layout="column">
    <AppBanner class="w-full">
      {{ messages.themeSampleText }}
      <template #action>{{ messages.themeSampleAction }}</template>
    </AppBanner>
  </SpecimenGroup>
</template>
