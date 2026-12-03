<script setup lang="ts">
import { computed } from 'vue'

import {
  movePreset,
  TIMELINE_FPS,
  trimPreset,
  type MotionOutlineLayer,
  type MotionPreset,
  type MotionOutlinePreset
} from '@open-pencil/scene-graph/motion'

import { useMotionTimeline } from './context'
import { motionTimelineStyles } from './ui'

/**
 * A preset a layer applies: its name, and a bar over when it plays, which drags to move it, trims
 * from either end, and picks the preset on a click.
 */
const { layer, preset } = defineProps<{ layer: MotionOutlineLayer; preset: MotionOutlinePreset }>()

const { store, duration, scale, labels, pick, isPicked, drag } = useMotionTimeline()
const styles = motionTimelineStyles()
const picked = computed(() => isPicked('preset', layer.node.id, preset.index))
const label = computed(() => labels.presetLabel(preset.preset))

/** What a drag on the bar does: move it, or trim it from its start or its end. */
type PresetGrip = 'move' | 'start' | 'end'

function dragPreset(event: PointerEvent, grip: PresetGrip) {
  const { preset: original, index, start, end } = preset
  // Within the timeline: playback stops at its end, so no preset is moved or trimmed past it,
  // and one frame long at least, unless the timeline itself is shorter.
  const limit = duration.value
  const shortest = Math.min(1 / TIMELINE_FPS, limit)
  const changed = (delta: number, snap: (seconds: number) => number) => {
    if (grip === 'move') return movePreset(original, snap(start + delta), limit)
    if (grip === 'start') return trimPreset(original, snap(start + delta), end, shortest, limit)
    return trimPreset(original, start, snap(end + delta), shortest, limit)
  }
  // The preset as the drag last wrote it, found again by itself in the layer's current list, so a
  // preset added or removed meanwhile is not the one changed; once it is gone, the drag stops.
  let current: MotionPreset | undefined = layer.node.motionPresets[index]
  const text = labels.messages.value
  drag.start(event, {
    label: grip === 'move' ? text.movePreset : text.trimPreset,
    nodeId: layer.node.id,
    apply: (delta, snap) => {
      const presets = store.graph.getNode(layer.node.id)?.motionPresets ?? []
      const at = current ? presets.indexOf(current) : -1
      if (at < 0) return {}
      const next = changed(delta, snap)
      current = next
      return { motionPresets: presets.toSpliced(at, 1, next) }
    },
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
