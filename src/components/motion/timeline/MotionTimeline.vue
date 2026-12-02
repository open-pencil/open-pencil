<script setup lang="ts">
import { onMounted, useTemplateRef } from 'vue'

import { useEditorStore } from '@/app/editor/active-store'
import { remToPx } from '@/app/shell/root-font-size'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'

import { provideMotionTimeline, TIMELINE_HEADS_REM } from './context'
import MotionTimelineRows from './MotionTimelineRows.vue'
import MotionTimelineRuler from './MotionTimelineRuler.vue'
import MotionTimelineToolbar from './MotionTimelineToolbar.vue'
import MotionTimelineZoom from './MotionTimelineZoom.vue'
import { motionTimelineStyles } from './ui'
import { useTimelineWheel } from './wheel'

/**
 * The Motion timeline under the canvas: the toolbar and ruler, then a row per layer that moves in
 * the selection's frame, its presets and keyed fields under it. The canvas draws the frame at
 * the playhead while the timeline is open.
 */
const store = useEditorStore()
const root = useTemplateRef<HTMLElement>('root')
const { frameId, outline, labels, scale } = provideMotionTimeline(store, root)
useTimelineWheel(
  root,
  scale,
  () => (root.value?.getBoundingClientRect().left ?? 0) + remToPx(TIMELINE_HEADS_REM)
)
const styles = motionTimelineStyles()

// Opening the timeline shows its frame at the playhead, at the start the first time.
onMounted(() => {
  if (frameId.value && store.state.motionPlayhead?.frameId !== frameId.value)
    store.setMotionPlayhead(frameId.value, 0)
})
</script>

<template>
  <section
    ref="root"
    data-test-id="motion-timeline"
    :class="styles.root()"
    :style="{ '--timeline-heads': `${TIMELINE_HEADS_REM}rem` }"
    :aria-label="labels.messages.value.timeline"
  >
    <div :class="styles.bar()">
      <MotionTimelineToolbar />
      <MotionTimelineRuler />
      <MotionTimelineZoom />
    </div>
    <AppPlaceholder
      v-if="!frameId || outline.length === 0"
      size="compact"
      :fill="false"
      :label="frameId ? labels.messages.value.nothingMoves : labels.messages.value.pickFrame"
    />
    <MotionTimelineRows v-else />
  </section>
</template>
