<script setup lang="ts">
import { computed } from 'vue'

import {
  keyableFieldOf,
  keyableValueAt,
  keyframeIndexAt,
  trackValueAt,
  type MotionOutlineLayer,
  type MotionOutlineTrack
} from '@open-pencil/scene-graph/motion'

import IconButton from '@/components/ui/button/IconButton.vue'

import { useMotionTimeline } from './context'
import MotionTimelineKeyframes from './MotionTimelineKeyframes.vue'
import { motionTimelineStyles } from './ui'

/**
 * A keyed field: its name, the previous and next keyframes around the playhead with a mark that
 * fills on one, the value at the playhead, and its keyframes along the lane.
 */
const { layer, track } = defineProps<{ layer: MotionOutlineLayer; track: MotionOutlineTrack }>()

const { store, playhead, labels, pickedTrack } = useMotionTimeline()
const styles = motionTimelineStyles()
const text = labels.messages

const keyframes = computed(() => track.track.keyframes)
const onKeyframe = computed(() => keyframeIndexAt(keyframes.value, playhead.time.value) !== -1)

/** The field's value at the playhead as Motion's fields show it: X where the layer is, not its move. */
const value = computed(() => {
  const field = keyableFieldOf(track.address)
  if (field) {
    const shown = keyableValueAt(layer.node, field, playhead.time.value, store.graph)
    return String(Math.round(shown * 100) / 100)
  }
  const at = trackValueAt(track.track, playhead.time.value)
  if (at?.type === 'FLOAT') return String(Math.round(at.value * 100) / 100)
  return ''
})
</script>

<template>
  <div :class="styles.row()" :data-current="pickedTrack(layer.node.id, track.address) || undefined">
    <div :class="styles.head()">
      <span :class="styles.name()">{{ labels.fieldLabel(track.address) }}</span>
      <IconButton
        :label="text.previousKeyframe"
        tabindex="-1"
        @click="playhead.jump(keyframes, -1)"
      >
        <icon-lucide-chevron-left data-direction="physical" class="size-3" />
      </IconButton>
      <span :class="styles.keyMark()" :data-on="onKeyframe || undefined" aria-hidden="true" />
      <IconButton :label="text.nextKeyframe" tabindex="-1" @click="playhead.jump(keyframes, 1)">
        <icon-lucide-chevron-right data-direction="physical" class="size-3" />
      </IconButton>
      <span :class="styles.value()">{{ value }}</span>
    </div>
    <MotionTimelineKeyframes :layer="layer" :track="track" />
  </div>
</template>
