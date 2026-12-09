<script setup lang="ts">
import { onBeforeUnmount, useTemplateRef, watch } from 'vue'

import { spriteFrameStart } from '@open-pencil/scene-graph/sprite'

import { useEditorStore } from '@/app/editor/active-store'
import { remToPx } from '@/app/shell/root-font-size'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'

import { provideMotionTimeline, TIMELINE_HEADS_REM } from './context'
import MotionTimelineRows from './MotionTimelineRows.vue'
import MotionTimelineRuler from './MotionTimelineRuler.vue'
import MotionTimelineSpriteRows from './MotionTimelineSpriteRows.vue'
import MotionTimelineToolbar from './MotionTimelineToolbar.vue'
import MotionTimelineZoom from './MotionTimelineZoom.vue'
import { motionTimelineStyles } from './ui'
import { useTimelineWheel } from './wheel'

/**
 * The Motion timeline under the canvas: the toolbar and ruler, then a row per layer that moves in
 * the selection's frame, its presets and keyed fields under it, or a sprite's layers and frames. The canvas draws the frame at
 * the playhead while the timeline is open.
 */
const store = useEditorStore()
const root = useTemplateRef<HTMLElement>('root')
const { frameId, sprite, outline, labels, scale } = provideMotionTimeline(store, root)
useTimelineWheel(
  root,
  scale,
  () => (root.value?.getBoundingClientRect().left ?? 0) + remToPx(TIMELINE_HEADS_REM)
)
const styles = motionTimelineStyles()

// Opening the timeline shows its frame at the playhead, at the start the first time.
// The playhead stands on the frame the timeline shows, at its start when that frame changes, so
// the canvas draws it, clicks and keys follow it, and the ruler reads its time.
// A sprite's playhead starts on the frame its layers show, so opening the timeline changes nothing.
watch(
  frameId,
  (id) => {
    if (!id || store.state.motionPlayhead?.frameId === id) return
    const data = sprite.value
    store.setMotionPlayhead(id, data ? spriteFrameStart(data, data.frame) : 0)
  },
  { immediate: true }
)
// Closing the timeline leaves Motion: layers draw as they rest, and edits change them again.
onBeforeUnmount(() => store.clearMotionPlayhead())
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
    <MotionTimelineSpriteRows v-if="sprite" />
    <AppPlaceholder
      v-else-if="!frameId || outline.length === 0"
      size="compact"
      :fill="false"
      :label="frameId ? labels.messages.value.nothingMoves : labels.messages.value.pickFrame"
    />
    <MotionTimelineRows v-else />
  </section>
</template>
