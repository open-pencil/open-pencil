<script setup lang="ts">
import { computed } from 'vue'

import type { SceneNode } from '@open-pencil/scene-graph'
import type { KeyableField } from '@open-pencil/scene-graph/motion'

import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'

import MotionPanelKeyButton from './MotionPanelKeyButton.vue'
import MotionPanelNumber from './MotionPanelNumber.vue'

/** How a field shows in a row: its name, the letter or unit beside it, and its range. */
export interface MotionPanelFieldSpec {
  field: KeyableField
  label: string
  icon?: string
  suffix?: string
  factor?: number
  min?: number
  max?: number
}

/** A labelled row of a layer's fields at the playhead, with the row's keyframe button. */
const { node, label, fields } = defineProps<{
  node: SceneNode
  label: string
  fields: readonly MotionPanelFieldSpec[]
}>()

const keyed = computed(() => fields.map((spec) => spec.field))
</script>

<template>
  <PanelFieldGroup :label="label">
    <PanelGrid :columns="fields.length === 1 ? 1 : 2">
      <MotionPanelNumber
        v-for="spec in fields"
        :key="spec.field"
        :node="node"
        :field="spec.field"
        :label="spec.label"
        :icon="spec.icon"
        :suffix="spec.suffix"
        :factor="spec.factor"
        :min="spec.min"
        :max="spec.max"
      />
      <template #actions>
        <MotionPanelKeyButton :node="node" :fields="keyed" :label="label" />
      </template>
    </PanelGrid>
  </PanelFieldGroup>
</template>
