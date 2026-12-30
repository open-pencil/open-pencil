<script setup lang="ts">
import { templateRef } from '@vueuse/core'

import type { GradientStop } from '@open-pencil/scene-graph'

import { useStopDrag } from '#vue/primitives/GradientEditor/useStopDrag'

const { stops, ui } = defineProps<{
  stops: GradientStop[]
  activeStopIndex: number
  barBackground: string
  ui?: {
    bar?: string
  }
}>()

const emit = defineEmits<{
  selectStop: [index: number]
  dragStop: [index: number, position: number]
}>()

const barRef = templateRef<HTMLElement>('barRef')
const { draggingIndex, stopPointerDown } = useStopDrag(barRef, {
  count: () => stops.length,
  position: (index) => stops[index].position,
  select: (index) => emit('selectStop', index),
  drag: (index, position) => emit('dragStop', index, position)
})

const actions = {
  stopPointerDown
}

defineExpose({ barRef })
</script>

<template>
  <div ref="barRef" :class="ui?.bar" :style="{ background: barBackground }">
    <slot
      :stops="stops"
      :active-stop-index="activeStopIndex"
      :bar-background="barBackground"
      :actions="actions"
      :dragging-index="draggingIndex"
    />
  </div>
</template>
