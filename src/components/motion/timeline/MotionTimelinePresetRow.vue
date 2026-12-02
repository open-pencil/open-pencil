<script setup lang="ts">
import { computed } from 'vue'

import {
  movePreset,
  TIMELINE_FPS,
  trimPreset,
  type MotionOutlineLayer,
  type MotionOutlinePreset
} from '@open-pencil/scene-graph/motion'

import { useMotionTimeline } from './context'
import { motionTimelineStyles } from './ui'

/**
 * A preset a layer applies: its name, and a bar over when it plays, which drags to move it, trims
 * from either end, and picks the preset on a click.
 */
const { layer, preset } = defineProps<{ layer: MotionOutlineLayer; preset: MotionOutlinePreset }>()

const { scale, labels, pick, isPicked, drag } = useMotionTimeline()
const styles = motionTimelineStyles()
const picked = computed(() => isPicked('preset', layer.node.id, preset.index))
const label = computed(() => labels.presetLabel(preset.preset))

/** What a drag on the bar does: move it, or trim it from its start or its end. */
type PresetGrip = 'move' | 'start' | 'end'

function dragPreset(event: PointerEvent, grip: PresetGrip) {
  const presets = layer.node.motionPresets
  const { preset: original, index, start, end } = preset
  const changed = (delta: number, snap: (seconds: number) => number) => {
    if (grip === 'move') return movePreset(original, snap(start + delta))
    if (grip === 'start') return trimPreset(original, snap(start + delta), end, 1 / TIMELINE_FPS)
    return trimPreset(original, start, snap(end + delta), 1 / TIMELINE_FPS)
  }
  const text = labels.messages.value
  drag.start(event, {
    label: grip === 'move' ? text.movePreset : text.trimPreset,
    nodeId: layer.node.id,
    apply: (delta, snap) => ({
      motionPresets: presets.map((each, at) => (at === index ? changed(delta, snap) : each))
    }),
    click: () => pick({ kind: 'preset', nodeId: layer.node.id, index })
  })
}
</script>

<template>
  <div :class="styles.row()" :data-current="picked || undefined">
    <div :class="styles.head()">
      <span :class="styles.name()">{{ label }}</span>
    </div>
    <div :class="styles.lane()" dir="ltr">
      <button
        type="button"
        tabindex="-1"
        data-slot="preset"
        :class="styles.presetBar()"
        :data-picked="picked || undefined"
        :style="{
          left: `${scale.x(preset.start)}px`,
          width: `${Math.max(8, scale.x(preset.end) - scale.x(preset.start))}px`
        }"
        @pointerdown="dragPreset($event, 'move')"
      >
        <span :class="styles.presetHandleStart()" @pointerdown.stop="dragPreset($event, 'start')" />
        {{ label }}
        <span :class="styles.presetHandleEnd()" @pointerdown.stop="dragPreset($event, 'end')" />
      </button>
    </div>
  </div>
</template>
