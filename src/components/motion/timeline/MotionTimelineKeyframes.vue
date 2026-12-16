<script setup lang="ts">
import { computed } from 'vue'

import {
  retimeKeyframe,
  type KeyframeTrack,
  type MotionOutlineLayer,
  type MotionOutlineTrack
} from '@open-pencil/scene-graph/motion'

import { useMotionTimeline } from './context'
import { motionTimelineStyles } from './ui'

/**
 * A field's keyframes along its lane, joined by a line. A keyframe drags to retime it, or picks
 * itself on a click; the stretch between two picks the easing that shapes it, which the Motion tab
 * then shows.
 */
const { layer, track } = defineProps<{ layer: MotionOutlineLayer; track: MotionOutlineTrack }>()

const { store, scale, labels, pick, isPicked, drag } = useMotionTimeline()
const styles = motionTimelineStyles()
const text = labels.messages

/** Room left either side of a keyframe for the keyframe itself, in pixels. */
const KEYFRAME_ROOM = 6

const nodeId = computed(() => layer.node.id)
const points = computed(() =>
  track.track.keyframes.map((keyframe, index) => ({ index, keyframe, x: scale.x(keyframe.time) }))
)
/** Drags keyframe `index` along the lane, between its neighbours; a press that stays put picks it. */
function dragKeyframe(event: PointerEvent, index: number) {
  const { address, track: original } = track
  const time = original.keyframes[index]?.time ?? 0
  const picked = { kind: 'keyframe' as const, nodeId: nodeId.value, address, index }
  // The track as the drag last wrote it: once it is undone or changed otherwise, the drag stops.
  let current: KeyframeTrack | undefined = store.graph.getNode(nodeId.value)?.keyframeTracks[
    address
  ]
  drag.start(event, {
    label: text.value.moveKeyframe,
    nodeId: nodeId.value,
    // The layer's tracks as they stand at each move, so another track changed meanwhile is kept.
    apply: (delta, snap) => {
      const tracks = store.graph.getNode(nodeId.value)?.keyframeTracks
      if (!current || tracks?.[address] !== current) return {}
      current = retimeKeyframe(original, index, snap(time + delta))
      return { keyframeTracks: { ...tracks, [address]: current } }
    },
    click: () => pick(picked)
  })
}

const segments = computed(() =>
  points.value.slice(1).map((to, offset) => {
    const from = points.value[offset]
    return { index: to.index, from: from.x, to: to.x }
  })
)
</script>

<template>
  <div :class="styles.lane()" dir="ltr">
    <span
      v-if="points.length > 1"
      :class="styles.trackLine()"
      :style="{ left: `${points[0].x}px`, width: `${(points.at(-1)?.x ?? 0) - points[0].x}px` }"
    />
    <template v-for="segment in segments" :key="`segment-${segment.index}`">
      <button
        type="button"
        tabindex="-1"
        data-slot="segment"
        :class="styles.segment()"
        :aria-label="text.easingInto({ number: String(segment.index + 1) })"
        :style="{
          left: `${segment.from + KEYFRAME_ROOM}px`,
          width: `${Math.max(0, segment.to - segment.from - KEYFRAME_ROOM * 2)}px`
        }"
        @click="pick({ kind: 'segment', nodeId, address: track.address, index: segment.index })"
      />
      <span
        v-if="isPicked('segment', nodeId, segment.index, track.address)"
        :class="styles.segmentBadge()"
        :style="{ left: `${(segment.from + segment.to) / 2}px` }"
      >
        <icon-lucide-spline class="size-3" />
      </span>
    </template>
    <button
      v-for="point in points"
      :key="`keyframe-${point.index}`"
      type="button"
      tabindex="-1"
      data-slot="keyframe"
      :class="styles.keyframe()"
      :data-picked="isPicked('keyframe', nodeId, point.index, track.address) || undefined"
      :aria-label="text.keyframeAt({ time: `${Math.round(point.keyframe.time * 1000)} ms` })"
      :style="{ left: `${point.x}px` }"
      @pointerdown="dragKeyframe($event, point.index)"
    />
  </div>
</template>
