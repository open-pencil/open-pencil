<script setup lang="ts">
import type { MIXED } from '@open-pencil/vue/controls/node-props'
import { useMessages } from '@open-pencil/vue/i18n'

import NumberField from '@/components/inputs/NumberField.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'

const { percent, disabled = false } = defineProps<{
  /** The selection's smoothing from 0 to 100, or mixed across the selected layers. */
  percent: number | typeof MIXED
  disabled?: boolean
}>()
const emit = defineEmits<{
  update: [percent: number]
  commit: [percent: number, previous: number]
  cancel: []
}>()

const panels = useMessages('panels')
</script>

<template>
  <PanelFieldGroup :label="panels.smoothing">
    <NumberField
      suffix="%"
      :model-value="percent"
      :min="0"
      :max="100"
      :disabled="disabled"
      :aria-label="panels.cornerSmoothing"
      data-property="corner-smoothing"
      @update:model-value="emit('update', $event)"
      @commit="(value: number, previous: number) => emit('commit', value, previous)"
      @cancel="emit('cancel')"
    >
      <template #icon>
        <icon-lucide-squircle class="size-3" />
      </template>
    </NumberField>
  </PanelFieldGroup>
</template>
