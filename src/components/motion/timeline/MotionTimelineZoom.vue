<script setup lang="ts">
import IconButton from '@/components/ui/button/IconButton.vue'

import { useMotionTimeline } from './context'
import { motionTimelineStyles } from './ui'

/** Zooms the lanes out and in. */
const { scale, labels } = useMotionTimeline()
const styles = motionTimelineStyles()
const ZOOM_STEP = 1.5
</script>

<template>
  <div :class="styles.zoom()">
    <IconButton :label="labels.messages.value.zoomOut" @click="scale.zoomBy(1 / ZOOM_STEP)">
      <icon-lucide-minus class="size-3.5" />
    </IconButton>
    <IconButton :label="labels.messages.value.zoomIn" @click="scale.zoomBy(ZOOM_STEP)">
      <icon-lucide-plus class="size-3.5" />
    </IconButton>
  </div>
</template>
