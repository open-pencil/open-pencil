<script setup lang="ts">
import { computed } from 'vue'

import { presetEasing, presetSpan, type MotionPreset } from '@open-pencil/scene-graph/motion'
import { useMessages } from '@open-pencil/vue/i18n'

import { easingLabel } from '@/components/variables/easing/presets'

import { useMotionLabels } from '../labels'
import { motionTimelineStyles } from '../ui'

/** When a preset plays and how it eases. Its own settings come with editing presets. */
const { preset } = defineProps<{ preset: MotionPreset }>()
const { messages } = useMotionLabels()
const styles = motionTimelineStyles()
const easingMessages = useMessages('variables/easing')

const seconds = (value: number) => `${Math.round(value * 1000) / 1000} s`
const rows = computed(() => {
  const span = presetSpan(preset)
  return [
    { label: messages.value.delay, value: seconds(span.start) },
    { label: messages.value.duration, value: seconds(span.end - span.start) },
    { label: messages.value.easing, value: easingLabel(presetEasing(preset), easingMessages.value) }
  ]
})
</script>

<template>
  <dl data-slot="preset-timing" :class="styles.facts({ class: 'pt-3' })">
    <template v-for="row in rows" :key="row.label">
      <dt :class="styles.factLabel()">{{ row.label }}</dt>
      <dd :class="styles.factValue()">{{ row.value }}</dd>
    </template>
  </dl>
</template>
