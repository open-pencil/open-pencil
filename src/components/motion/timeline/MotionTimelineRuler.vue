<script setup lang="ts">
import { SliderRoot, SliderThumb, SliderTrack } from 'reka-ui'
import { computed } from 'vue'

import { TIMELINE_FPS } from '@open-pencil/scene-graph/motion'

import { useMotionTimeline } from './context'
import { keepNavigationKeys } from './keys'
import { motionTimelineStyles } from './ui'

/**
 * The ruler, which is the playhead's slider: a click or a drag moves it, the arrows step it a
 * frame, Shift with them ten, and Home and End take it to either end.
 */
const { frameId, duration, scale, playhead, labels } = useMotionTimeline()
const styles = motionTimelineStyles()

const position = computed({
  get: () => [playhead.time.value],
  set: (values: number[] | undefined) => {
    const seconds = values?.[0]
    if (seconds !== undefined) playhead.seek(seconds)
  }
})
</script>

<template>
  <div :class="styles.ruler()" dir="ltr">
    <SliderRoot
      v-model="position"
      :min="0"
      :max="duration"
      :step="1 / TIMELINE_FPS"
      :disabled="!frameId"
      thumb-alignment="overflow"
      :class="styles.slider()"
      :style="{ left: `${scale.x(0)}px`, width: `${duration * scale.pixelsPerSecond.value}px` }"
      @keydown="keepNavigationKeys"
    >
      <SliderTrack :class="styles.track()">
        <template v-for="tick in scale.ticks.value" :key="tick.at">
          <span
            :class="styles.tick()"
            :style="{ left: `${tick.at * scale.pixelsPerSecond.value}px` }"
          />
          <span
            :class="styles.tickLabel()"
            :style="{ left: `${tick.at * scale.pixelsPerSecond.value}px` }"
          >
            {{ tick.label }}
          </span>
        </template>
      </SliderTrack>
      <SliderThumb
        :class="styles.playhead()"
        :aria-label="labels.messages.value.playhead"
        data-test-id="motion-timeline-playhead"
      />
    </SliderRoot>
  </div>
</template>
