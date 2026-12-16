<script setup lang="ts">
import MotionTimelineLayerRow from './MotionTimelineLayerRow.vue'
import MotionTimelinePresetRow from './MotionTimelinePresetRow.vue'
import MotionTimelineTrackRow from './MotionTimelineTrackRow.vue'
import type { MotionTimelineItem } from './tree'

/** A row of the timeline: a layer, a preset it applies, or a field it keys. */
const { item, expanded } = defineProps<{ item: MotionTimelineItem; expanded: boolean }>()
const emit = defineEmits<{ toggle: [] }>()
</script>

<template>
  <MotionTimelineLayerRow
    v-if="item.kind === 'layer'"
    :layer="item.layer"
    :expanded="expanded"
    @toggle="emit('toggle')"
  />
  <MotionTimelinePresetRow
    v-else-if="item.kind === 'preset'"
    :layer="item.layer"
    :preset="item.preset"
  />
  <MotionTimelineTrackRow v-else :layer="item.layer" :track="item.track" />
</template>
