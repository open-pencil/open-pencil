<script setup lang="ts">
import { computed, ref } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import { THEMED_COMPONENTS } from '@/components/ui/theming/components'

import SpecimenGroup from './SpecimenGroup.vue'
import { variantValues } from './values'

type SegmentedControlSize = 'sm' | 'md' | 'touch'

const messages = useMessages('settings')
const panels = useMessages('panels')
const sizes = variantValues<SegmentedControlSize>(THEMED_COMPONENTS.segmentedControl, 'size')
const options = computed(() =>
  [1, 2, 3].map((number) => ({
    value: `option-${number}`,
    label: messages.value.themeSampleOption({ number })
  }))
)
const withDisabled = computed(() =>
  options.value.map((option, index) => ({ ...option, disabled: index === 2 }))
)
const icons = computed(() => [
  { value: 'width', label: panels.value.width },
  { value: 'height', label: panels.value.height }
])
const chosen = ref('option-1')
const icon = ref('width')
</script>

<template>
  <SpecimenGroup label="size" layout="column">
    <SegmentedControl
      v-for="size in sizes"
      :key="size"
      v-model="chosen"
      :size="size"
      :options="options"
      :label="messages.themeSampleLabel"
    />
  </SpecimenGroup>
  <SpecimenGroup label="disabled option">
    <SegmentedControl v-model="chosen" :options="withDisabled" :label="messages.themeSampleLabel" />
  </SpecimenGroup>
  <SpecimenGroup label="icons">
    <SegmentedControl v-model="icon" :options="icons" :label="messages.themeSampleLabel" tooltips>
      <template #option="{ option }">
        <icon-lucide-move-horizontal v-if="option.value === 'width'" class="size-3" />
        <icon-lucide-move-vertical v-else class="size-3" />
      </template>
    </SegmentedControl>
  </SpecimenGroup>
</template>
