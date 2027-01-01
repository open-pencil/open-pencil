<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import InputGroup from '@/components/ui/input/InputGroup.vue'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'
import type { ControlSize } from '@/theme/control'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

const messages = useMessages('settings')
const sizes = variantValues<ControlSize>(THEMED_COMPONENTS.inputGroup, 'size')
</script>

<template>
  <SpecimenGroup label="size" layout="column">
    <InputGroup v-for="size in sizes" :key="size" :size="size" class="w-full">
      <p class="px-3 pt-2 text-xs text-muted">{{ messages.themeSampleText }}</p>
      <template #leading>
        <IconButton :label="messages.themeSampleAction" :size="size"
          ><icon-lucide-plus class="size-3.5"
        /></IconButton>
      </template>
      <template #model>
        <AppButton variant="ghost" size="xs">{{ size }}</AppButton>
      </template>
      <template #actions>
        <IconButton :label="messages.themeSampleAction" :size="size"
          ><icon-lucide-arrow-up class="size-3.5"
        /></IconButton>
      </template>
    </InputGroup>
  </SpecimenGroup>
  <SpecimenGroup label="attachment" layout="column">
    <InputGroup class="w-full">
      <template #attachment>
        <span class="inline-flex items-center gap-1.5 rounded bg-panel-field px-2 py-1 text-2xs">
          <icon-lucide-frame class="size-3" />{{ messages.themeSampleLabel }}
        </span>
      </template>
      <p class="px-3 pt-2 text-xs text-muted">{{ messages.themeSampleText }}</p>
      <template #actions>
        <IconButton :label="messages.themeSampleAction"
          ><icon-lucide-arrow-up class="size-3.5"
        /></IconButton>
      </template>
    </InputGroup>
  </SpecimenGroup>
  <SpecimenGroup label="disabled" layout="column">
    <InputGroup disabled class="w-full">
      <p class="px-3 pt-2 text-xs text-muted">{{ messages.themeSampleText }}</p>
      <template #actions>
        <IconButton :label="messages.themeSampleAction" disabled
          ><icon-lucide-arrow-up class="size-3.5"
        /></IconButton>
      </template>
    </InputGroup>
  </SpecimenGroup>
</template>
