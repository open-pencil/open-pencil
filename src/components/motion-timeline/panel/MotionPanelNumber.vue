<script setup lang="ts">
import type { SceneNode } from '@open-pencil/scene-graph'
import type { KeyableField } from '@open-pencil/scene-graph/motion'

import { useEditorStore } from '@/app/editor/active-store'
import NumberField from '@/components/inputs/NumberField.vue'

import { useKeyedField } from './keyed-field'

/** One of a layer's fields at the playhead; a changed value keys it there. */
const {
  node,
  field,
  factor = 1
} = defineProps<{
  node: SceneNode
  field: KeyableField
  label: string
  icon?: string
  suffix?: string
  /** How many of the shown units one of the field's own is: 100 for a percentage. */
  factor?: number
  min?: number
  max?: number
}>()

const store = useEditorStore()
const keyed = useKeyedField(store, () => node, field, factor)
</script>

<template>
  <NumberField
    :icon="icon"
    :suffix="suffix"
    :min="min"
    :max="max"
    :data-property="field"
    :aria-label="label"
    :model-value="keyed.shown.value"
    @update:model-value="keyed.update"
    @commit="(value: number) => keyed.commit(value)"
    @cancel="keyed.cancel"
  >
    <template v-if="$slots.icon" #icon><slot name="icon" /></template>
  </NumberField>
</template>
