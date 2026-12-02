<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverTrigger, ToolbarButton } from 'reka-ui'
import { computed } from 'vue'

import { motionTimeline } from '@open-pencil/scene-graph/motion'

import IconButton from '@/components/ui/button/IconButton.vue'
import AppPopoverRoot from '@/components/ui/overlay/AppPopoverRoot.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'

import { useMotionTimeline } from './context'
import { motionTimelineStyles } from './ui'

/** The timeline's own settings: how long it runs and whether it plays once or loops. */
const { store, frame, duration, labels } = useMotionTimeline()
const styles = motionTimelineStyles()
const popover = usePopoverUI({ content: 'w-60 p-3' })
const text = labels.messages

const playbackOptions = computed(() => [
  { value: 'once', label: text.value.playOnce },
  { value: 'loop', label: text.value.playLoop }
])

const playback = computed({
  get: () => (frame.value && motionTimeline(frame.value).loop ? 'loop' : 'once'),
  set: (mode: string) => {
    if (!frame.value) return
    store.updateNodeWithUndo(
      frame.value.id,
      { timeline: { ...motionTimeline(frame.value), loop: mode === 'loop' } },
      text.value.playback
    )
  }
})
</script>

<template>
  <AppPopoverRoot>
    <PopoverTrigger as-child>
      <ToolbarButton as-child>
        <IconButton :label="text.timelineSettings" :disabled="!frame">
          <icon-lucide-settings-2 class="size-3.5" />
        </IconButton>
      </ToolbarButton>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent :class="popover.content" side="top" align="start" :side-offset="6">
        <div :class="styles.settings()">
          <p :class="styles.settingsTitle()">{{ text.timelineTitle }}</p>
          <div :class="styles.settingsRow()">
            <span :class="styles.settingsLabel()">{{ text.duration }}</span>
            <span :class="styles.settingsValue()">{{ duration }} s</span>
          </div>
          <SegmentedControl v-model="playback" :options="playbackOptions" :label="text.playback" />
        </div>
      </PopoverContent>
    </PopoverPortal>
  </AppPopoverRoot>
</template>
