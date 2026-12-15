<script setup lang="ts">
import { useId } from 'vue'

import { MIXED } from '@open-pencil/vue/controls/node-props'
import type { VariableModeChoice } from '@open-pencil/vue/controls/variable-modes'
import { useMessages } from '@open-pencil/vue/i18n'

import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import type { AppSelectGroup } from '@/components/ui/select/select'

import { AUTO_MODE, autoModeLabel } from './labels'

/**
 * A field for each collection the layers can show a mode of, such as a frame's theme: its name as
 * the label, as the panel's other fields have, over a select of Auto (the inherited mode, which
 * also clears one the layers set) or a mode, across the panel so long names fit.
 */
const { choices } = defineProps<{ choices: VariableModeChoice[] }>()
const emit = defineEmits<{ set: [collectionId: string, modeId: string | null] }>()

const panels = useMessages('panels')
const MIXED_MODE = ':mixed'
const idPrefix = useId()

/** The ID that ties a collection's label to its select, so clicking the label focuses it. */
function selectId(choice: VariableModeChoice): string {
  return `${idPrefix}-${choice.collectionId}`
}

function groups(choice: VariableModeChoice): AppSelectGroup<string>[] {
  const mixed =
    choice.value === MIXED ? [{ options: [{ value: MIXED_MODE, label: panels.value.mixed }] }] : []
  return [
    ...mixed,
    { options: [{ value: AUTO_MODE, label: autoModeLabel(panels.value, choice) }] },
    {
      label: panels.value.variableModeHeading,
      options: choice.modes.map((mode) => ({ value: mode.modeId, label: mode.name }))
    }
  ]
}

function current(choice: VariableModeChoice): string {
  if (choice.value === MIXED) return MIXED_MODE
  return choice.value ?? AUTO_MODE
}

function select(choice: VariableModeChoice, value: string) {
  if (value === MIXED_MODE) return
  emit('set', choice.collectionId, value === AUTO_MODE ? null : value)
}
</script>

<template>
  <div v-if="choices.length > 0" class="mt-1.5 flex flex-col gap-1">
    <PanelFieldGroup
      v-for="choice in choices"
      :key="choice.collectionId"
      :label="choice.label"
      :for="selectId(choice)"
      data-variable-mode-row
    >
      <AppSelect
        :id="selectId(choice)"
        :model-value="current(choice)"
        :label="choice.label"
        :groups="groups(choice)"
        @update:model-value="(value: string) => select(choice, value)"
      />
    </PanelFieldGroup>
  </div>
</template>
