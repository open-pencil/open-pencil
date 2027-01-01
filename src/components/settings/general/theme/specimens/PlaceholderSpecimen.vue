<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import AppButton from '@/components/ui/button/AppButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

type PlaceholderSize = 'compact' | 'panel' | 'page'

const messages = useMessages('settings')
const sizes = variantValues<PlaceholderSize>(THEMED_COMPONENTS.placeholder, 'size')
</script>

<template>
  <SpecimenGroup v-for="size in sizes" :key="size" :label="`size: ${size}`" layout="column">
    <div class="w-full rounded border border-border">
      <AppPlaceholder
        :size="size"
        :fill="false"
        :label="messages.themeSampleHeading"
        :description="messages.themeSampleText"
      >
        <template #icon><icon-lucide-inbox class="size-4" /></template>
        <template #action>
          <AppButton variant="outline" size="xs">{{ messages.themeSampleAction }}</AppButton>
        </template>
      </AppPlaceholder>
    </div>
  </SpecimenGroup>
  <SpecimenGroup label="fill: true · body" layout="column">
    <div class="flex h-40 w-full flex-col rounded border border-border">
      <AppPlaceholder :label="messages.themeSampleHeading">
        <p class="text-2xs text-muted">{{ messages.themeSampleText }}</p>
      </AppPlaceholder>
    </div>
  </SpecimenGroup>
</template>
