<script setup lang="ts">
import { ToolbarButton, ToolbarRoot } from 'reka-ui'
import { computed } from 'vue'

import IconButton from '@/components/ui/button/IconButton.vue'

import { useMotionTimeline } from './context'
import MotionTimelineSettings from './MotionTimelineSettings.vue'
import { motionTimelineStyles } from './ui'

/** Play, add a keyframe, the timecode, the timeline's settings, and folding every row. */
const { frameId, sprite, outline, ui, playhead, labels } = useMotionTimeline()
const styles = motionTimelineStyles()
const text = labels.messages

const allCollapsed = computed(
  () =>
    outline.value.length > 0 &&
    outline.value.every((layer) => ui.collapsed.value.has(layer.node.id))
)

function toggleAll() {
  ui.collapsed.value = allCollapsed.value
    ? new Set()
    : new Set(outline.value.map((layer) => layer.node.id))
}
</script>

<template>
  <ToolbarRoot :class="styles.toolbar()" :aria-label="text.timeline">
    <ToolbarButton as-child>
      <IconButton
        :label="playhead.playing.value ? text.pause : text.play"
        :disabled="!frameId"
        data-test-id="motion-timeline-play"
        @click="playhead.togglePlay"
      >
        <icon-lucide-pause v-if="playhead.playing.value" class="size-3.5" />
        <icon-lucide-play v-else class="size-3.5" />
      </IconButton>
    </ToolbarButton>
    <ToolbarButton v-if="!sprite" as-child>
      <IconButton :label="text.addKeyframe" disabled>
        <icon-lucide-diamond-plus class="size-3.5" />
      </IconButton>
    </ToolbarButton>
    <span :class="styles.timecode()" data-test-id="motion-timeline-timecode">
      {{ playhead.timecode.value }}<span :class="styles.timecodeUnit()">ms</span>
    </span>
    <!-- A sprite's frames set how long it plays, and it always loops. -->
    <MotionTimelineSettings v-if="!sprite" />
    <span :class="styles.spacer()" />
    <ToolbarButton v-if="!sprite" as-child>
      <IconButton :label="allCollapsed ? text.expandAll : text.collapseAll" @click="toggleAll">
        <icon-lucide-list-collapse class="size-3.5" />
      </IconButton>
    </ToolbarButton>
  </ToolbarRoot>
</template>
