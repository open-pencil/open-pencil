<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import AppInput from '@/components/ui/input/AppInput.vue'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'
import type { ControlSize } from '@/theme/control'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

type InputTone = 'default' | 'panel'
type InputDensity = 'compact' | 'comfortable'
type InputState = 'idle' | 'mixed' | 'bound' | 'invalid'

const messages = useMessages('settings')
const theme = THEMED_COMPONENTS.input
const tones = variantValues<InputTone>(theme, 'tone')
const sizes = variantValues<ControlSize>(theme, 'size')
const densities = variantValues<InputDensity>(theme, 'density')
const states = variantValues<InputState>(theme, 'state')
</script>

<template>
  <SpecimenGroup v-for="tone in tones" :key="tone" :label="`tone: ${tone}`" layout="column">
    <AppInput
      v-for="size in sizes"
      :key="size"
      :tone="tone"
      :size="size"
      :model-value="size"
      :aria-label="messages.themeSampleLabel"
      class="w-48"
    />
  </SpecimenGroup>
  <SpecimenGroup label="density" layout="column">
    <AppInput
      v-for="density in densities"
      :key="density"
      :density="density"
      :model-value="density"
      :aria-label="messages.themeSampleLabel"
      class="w-48"
    />
  </SpecimenGroup>
  <SpecimenGroup label="state">
    <AppInput
      v-for="state in states"
      :key="state"
      tone="panel"
      size="xs"
      :state="state"
      :model-value="state"
      :aria-label="messages.themeSampleLabel"
      class="w-24"
    />
  </SpecimenGroup>
  <SpecimenGroup label="placeholder · disabled · readonly">
    <AppInput
      model-value=""
      :placeholder="messages.themeSampleLabel"
      :aria-label="messages.themeSampleLabel"
      class="w-32"
    />
    <AppInput
      :model-value="messages.themeSampleValue"
      disabled
      :aria-label="messages.themeSampleLabel"
      class="w-32"
    />
    <AppInput
      :model-value="messages.themeSampleValue"
      readonly
      :aria-label="messages.themeSampleLabel"
      class="w-32"
    />
  </SpecimenGroup>
  <SpecimenGroup label="leading · trailing">
    <AppInput
      model-value=""
      type="search"
      :placeholder="messages.themeSampleLabel"
      :aria-label="messages.themeSampleLabel"
      class="w-40"
    >
      <template #leading><icon-lucide-search class="size-3.5" /></template>
    </AppInput>
    <AppInput
      :model-value="messages.themeSampleValue"
      :aria-label="messages.themeSampleLabel"
      class="w-40"
    >
      <template #trailing><icon-lucide-x class="size-3.5" /></template>
    </AppInput>
    <AppInput
      model-value="240"
      tone="panel"
      size="xs"
      :aria-label="messages.themeSampleLabel"
      class="w-24"
    >
      <template #leading>W</template>
    </AppInput>
  </SpecimenGroup>
</template>
