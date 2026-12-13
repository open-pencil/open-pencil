<script setup lang="ts">
import { computed } from 'vue'

import { useLottie } from '@open-pencil/vue/controls/lottie'
import { useMessages } from '@open-pencil/vue/i18n'

import NumberField from '@/components/inputs/NumberField.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelGrid from '@/components/ui/panel/PanelGrid.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/**
 * The Lottie animation the selected layer plays: which file it is, and how it plays on its
 * frame's timeline, which Preview, presentations, and the timeline under the canvas all follow.
 */
const motion = useMessages('panels/motion')
const { animation, duration, loop, speed, start, setLoop, setSpeed, setStart } = useLottie()

const playbackOptions = computed(() => [
  { value: 'loop', label: motion.value.playLoop },
  { value: 'once', label: motion.value.playOnce }
])

const playback = computed({
  get: () => (loop.value ? 'loop' : 'once'),
  set: (mode: string) => setLoop(mode === 'loop')
})

const info = computed(() =>
  animation.value
    ? motion.value.lottieInfo({
        duration: Math.round(duration.value * 100) / 100,
        frameRate: Math.round(animation.value.frameRate * 100) / 100,
        width: Math.round(animation.value.width),
        height: Math.round(animation.value.height)
      })
    : ''
)
</script>

<template>
  <PanelSection v-if="animation" :label="motion.lottie" data-property="lottie">
    <p v-if="animation.name" class="truncate text-xs" data-property="lottie-name">
      {{ animation.name }}
    </p>
    <p class="text-2xs text-muted" data-property="lottie-info">{{ info }}</p>
    <PanelGrid :columns="2" class="mt-1.5">
      <PanelFieldGroup :label="motion.playback">
        <AppSelect
          v-model="playback"
          :label="motion.playback"
          :options="playbackOptions"
          data-property="lottie-playback"
        />
      </PanelFieldGroup>
      <PanelFieldGroup :label="motion.speed">
        <NumberField
          :model-value="speed"
          :min="0.1"
          :step="0.1"
          suffix="×"
          :aria-label="motion.speed"
          data-property="lottie-speed"
          @commit="setSpeed"
        />
      </PanelFieldGroup>
      <PanelFieldGroup :label="motion.delay">
        <NumberField
          :model-value="Math.round(start * 1000)"
          :min="0"
          :step="100"
          suffix="ms"
          :aria-label="motion.delay"
          data-property="lottie-delay"
          @commit="(value: number) => setStart(value / 1000)"
        />
      </PanelFieldGroup>
    </PanelGrid>
  </PanelSection>
</template>
