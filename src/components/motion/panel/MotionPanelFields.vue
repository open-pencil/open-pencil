<script setup lang="ts">
import { computed } from 'vue'

import type { SceneNode } from '@open-pencil/scene-graph'
import {
  keyableAddress,
  layerTracks,
  TURN_MOTION_FIELDS,
  type KeyableField
} from '@open-pencil/scene-graph/motion'
import { NO_PERSPECTIVE } from '@open-pencil/scene-graph/transform3d'
import { useMessages } from '@open-pencil/vue/i18n'

import PanelSection from '@/components/ui/panel/PanelSection.vue'

import { useMotionLabels } from '../labels'
import MotionPanelFieldRow, { type MotionPanelFieldSpec } from './MotionPanelFieldRow.vue'
import { motionPanelStyles } from './ui'

/**
 * A layer's fields at the playhead, as Figma's Motion panel shows them: where it is, how it turns
 * and scales, its size, and its look, with its turn in space once it has one. Changing one keys it at the playhead.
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

interface Section {
  key: string
  label: string
  rows: Row[]
}

const space = useMessages('panels/depth')

/**
 * The layer's turn in space and the perspective of a frame, each once it has one or keys one, as
 * Figma keeps them with a layer's effects. A turn kept as functions has no angles to key.
 */
const spaceSections = computed<Section[]>(() => {
  const text = space.value
  const tracks = new Set(layerTracks(node).map(([address]) => address))
  const keys = (field: KeyableField) => tracks.has(keyableAddress(field))
  const row = (field: KeyableField, label: string, suffix?: string, min?: number): Row => ({
    key: field,
    label,
    fields: [{ field, label, suffix, min }]
  })
  const turns = node.transform3d?.type === 'FIXED_ORDER' || TURN_MOTION_FIELDS.some(keys)
  const seen = (node.scene3d?.perspective ?? NO_PERSPECTIVE) >= 0 || keys('perspective')
  return [
    ...(turns
      ? [
          {
            key: 'transform-3d',
            label: text.transform,
            rows: [
              row('rotationX', text.rotationX, '°'),
              row('rotationY', text.rotationY, '°'),
              row('rotationZ', text.rotationZ, '°'),
              row('translationZ', text.depth)
            ]
          }
        ]
      : []),
    ...(seen
      ? [
          {
            key: 'perspective',
            label: text.perspective,
            rows: [row('perspective', text.perspective, undefined, 0)]
          }
        ]
      : [])
  ]
})

const sections = computed<Section[]>(() => {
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
    },
    ...spaceSections.value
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
