<script setup lang="ts">
import { PopoverClose, PopoverContent, PopoverPortal, PopoverTrigger, ToolbarButton } from 'reka-ui'
import { computed, ref } from 'vue'

import { motionTimeline, type MotionTimeline } from '@open-pencil/scene-graph/motion'
import { useMessages } from '@open-pencil/vue/i18n'

import NumberField from '@/components/inputs/NumberField.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppPopoverRoot from '@/components/ui/overlay/AppPopoverRoot.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'

import { useMotionTimeline } from './context'
import { motionTimelineStyles } from './ui'

/**
 * The timeline's own settings, laid out as a settings popover beside a panel is: how long the
 * timeline runs, and whether it plays once or loops, in icons as Figma's Loop row shows them.
 */
const { store, frame, labels } = useMotionTimeline()
const styles = motionTimelineStyles()
const common = useMessages('common')
const popover = usePopoverUI({
  content: 'w-60 max-w-[calc(100vw-1rem)]',
  header: 'flex items-center gap-1.5 border-b border-border px-3 py-2',
  body: 'flex flex-col gap-3 p-3'
})
const text = labels.messages

function edit(change: Partial<MotionTimeline>, label: string) {
  if (!frame.value) return
  store.updateNodeWithUndo(
    frame.value.id,
    { timeline: { ...motionTimeline(frame.value), ...change } },
    label
  )
}

/** The duration while its field is scrubbed; only the commit changes the document. */
const liveDuration = ref<number | null>(null)
const durationMs = computed(
  () =>
    liveDuration.value ??
    (frame.value ? Math.round(motionTimeline(frame.value).duration * 1000) : 0)
)
function setDuration(ms: number) {
  liveDuration.value = null
  if (ms > 0) edit({ duration: ms / 1000 }, text.value.duration)
}

const playbackOptions = computed(() => [
  { value: 'once', label: text.value.playOnce },
  { value: 'loop', label: text.value.playLoop }
])
const playback = computed({
  get: () => (frame.value && motionTimeline(frame.value).loop ? 'loop' : 'once'),
  set: (mode: string) => edit({ loop: mode === 'loop' }, text.value.playback)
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
      <PopoverContent
        :class="popover.content"
        side="top"
        align="start"
        :side-offset="6"
        :aria-label="text.timelineSettings"
      >
        <div :class="popover.header">
          <h3 :class="styles.settingsTitle()">{{ text.timelineTitle }}</h3>
          <PopoverClose as-child>
            <AppButton :aria-label="common.close" class="ms-auto">
              <icon-lucide-x class="size-3.5" />
            </AppButton>
          </PopoverClose>
        </div>
        <div :class="popover.body">
          <PanelFieldGroup :label="text.duration">
            <NumberField
              :model-value="durationMs"
              :min="10"
              :step="100"
              suffix="ms"
              :aria-label="text.duration"
              data-test-id="motion-timeline-duration"
              @update:model-value="liveDuration = $event"
              @commit="setDuration"
              @cancel="liveDuration = null"
            >
              <template #icon><icon-lucide-clock class="size-3.5" /></template>
            </NumberField>
          </PanelFieldGroup>
          <PanelFieldGroup :label="text.playback">
            <SegmentedControl v-model="playback" :options="playbackOptions" :label="text.playback">
              <template #option="{ option }">
                <icon-lucide-arrow-right-to-line
                  v-if="option.value === 'once'"
                  data-direction="physical"
                  class="size-3.5"
                />
                <icon-lucide-repeat v-else class="size-3.5" />
              </template>
            </SegmentedControl>
          </PanelFieldGroup>
        </div>
      </PopoverContent>
    </PopoverPortal>
  </AppPopoverRoot>
</template>
