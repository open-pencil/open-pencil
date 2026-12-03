<script setup lang="ts">
import { computed } from 'vue'

import type { SceneNode } from '@open-pencil/scene-graph'
import { useMessages } from '@open-pencil/vue/i18n'

import PanelSection from '@/components/ui/panel/PanelSection.vue'

import { useMotionLabels } from '../labels'
import MotionPanelFieldRow, { type MotionPanelFieldSpec } from './MotionPanelFieldRow.vue'
import { motionPanelStyles } from './ui'

/**
 * A layer's fields at the playhead, as Figma's Motion panel shows them: where it is, how it turns
 * and scales, its size, and its look. Changing one keys it at the playhead.
 */
const { node } = defineProps<{ node: SceneNode }>()
const { messages } = useMotionLabels()
const panels = useMessages('panels')
const styles = motionPanelStyles()

interface Row {
  key: string
  label: string
  fields: MotionPanelFieldSpec[]
}

const sections = computed<{ key: string; label: string; rows: Row[] }[]>(() => {
  const text = messages.value
  return [
    {
      key: 'transform',
      label: text.transform,
      rows: [
        {
          key: 'position',
          label: text.position,
          fields: [
            { field: 'x', label: panels.value.xAxis, icon: 'X' },
            { field: 'y', label: panels.value.yAxis, icon: 'Y' }
          ]
        },
        {
          key: 'scale',
          label: text.scale,
          fields: [
            { field: 'scaleX', label: text.scaleX, icon: 'X', suffix: '%' },
            { field: 'scaleY', label: text.scaleY, icon: 'Y', suffix: '%' }
          ]
        },
        {
          key: 'rotation',
          label: text.rotation,
          // Keyframes may turn a layer more than once, as a spin does: no bound of one turn.
          fields: [{ field: 'rotation', label: text.rotation, suffix: '°' }]
        }
      ]
    },
    {
      key: 'layout',
      label: text.layout,
      rows: [
        {
          key: 'size',
          label: text.size,
          fields: [
            { field: 'width', label: text.width, icon: 'W', min: 0 },
            { field: 'height', label: text.height, icon: 'H', min: 0 }
          ]
        }
      ]
    },
    {
      key: 'appearance',
      label: text.appearance,
      rows: [
        {
          key: 'opacity',
          label: text.opacity,
          fields: [{ field: 'opacity', label: text.opacity, suffix: '%', min: 0, max: 100 }]
        },
        {
          key: 'corner-radius',
          label: text.cornerRadius,
          fields: [{ field: 'cornerRadius', label: text.cornerRadius, min: 0 }]
        }
      ]
    }
  ]
})
</script>

<template>
  <PanelSection v-for="section in sections" :key="section.key" :label="section.label">
    <div :class="styles.fieldRows()">
      <!-- Keyed by the layer too: a field still being edited when the selection changes is
           replaced, and its edit keys the layer it was editing, not the one selected next. -->
      <MotionPanelFieldRow
        v-for="row in section.rows"
        :key="`${node.id}:${row.key}`"
        :node="node"
        :label="row.label"
        :fields="row.fields"
      />
    </div>
  </PanelSection>
</template>
