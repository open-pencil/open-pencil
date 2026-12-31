<script setup lang="ts">
import { computed, ref } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import AppSelect from '@/components/ui/select/AppSelect.vue'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'
import type { ControlSize } from '@/theme/control'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

const messages = useMessages('settings')
const sizes = variantValues<ControlSize>(THEMED_COMPONENTS.select, 'size')
const options = computed(() =>
  [1, 2, 3].map((number) => ({
    value: `option-${number}`,
    label: messages.value.themeSampleOption({ number })
  }))
)
const chosen = ref('option-1')
const unset = ref('')
</script>

<template>
  <SpecimenGroup label="size" layout="column">
    <AppSelect
      v-for="size in sizes"
      :key="size"
      v-model="chosen"
      :size="size"
      :options="options"
      :label="messages.themeSampleLabel"
      class="w-48"
    />
  </SpecimenGroup>
  <SpecimenGroup label="placeholder · disabled">
    <AppSelect
      v-model="unset"
      :options="options"
      :placeholder="messages.themeSampleLabel"
      :label="messages.themeSampleLabel"
      class="w-36"
    />
    <AppSelect
      v-model="chosen"
      :options="options"
      :label="messages.themeSampleLabel"
      disabled
      class="w-36"
    />
  </SpecimenGroup>
  <SpecimenGroup label="leading · displayLabel">
    <AppSelect v-model="chosen" :options="options" :label="messages.themeSampleLabel" class="w-36">
      <template #leading><icon-lucide-frame class="me-1.5 size-3 shrink-0 text-muted" /></template>
    </AppSelect>
    <AppSelect
      v-model="chosen"
      :options="options"
      :label="messages.themeSampleLabel"
      :display-label="messages.themeSampleValue"
      class="w-36"
    />
  </SpecimenGroup>
</template>
