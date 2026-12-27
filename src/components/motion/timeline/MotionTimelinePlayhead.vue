<script setup lang="ts">
import { useMotionTimeline } from './context'
import { motionTimelineStyles } from './ui'

/** The playhead's line over the lanes: its own component, so moving it renders nothing else. */
const { scale, playhead } = useMotionTimeline()
const styles = motionTimelineStyles()
</script>

<template>
  <div :class="styles.lanesOverlay()" dir="ltr" aria-hidden="true">
    <span :class="styles.playheadLine()" :style="{ left: `${scale.x(playhead.time.value)}px` }" />
  </div>
</template>
