<script setup lang="ts">
import { computed, ref } from 'vue'

import type { Easing } from '@open-pencil/scene-graph'
import { presetEasing, presetSpan, type MotionPreset } from '@open-pencil/scene-graph/motion'
import { motionControl } from '@open-pencil/vue/controls/motion'
import { useMessages } from '@open-pencil/vue/i18n'
import { useSceneComputed } from '@open-pencil/vue/internal/scene-computed'

import { useEditorStore } from '@/app/editor/active-store'
import MotionFields from '@/components/inputs/MotionFields.vue'
import NumberField from '@/components/inputs/NumberField.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import { useMotionLabels } from '../labels'
import { motionPanelStyles } from './ui'

/**
 * A preset's timing: when it starts on the timeline, and how long it plays and how it eases, in
 * the fields the deck's animations use. Its own settings come with editing presets.
 */
const { nodeId, index, preset } = defineProps<{
  nodeId: string
  index: number
  preset: MotionPreset
}>()

const store = useEditorStore()
const { messages, presetLabel } = useMotionLabels()
const slides = useMessages('slides')
const styles = motionPanelStyles()

/** Milliseconds to the hundredth, as the duration field reads them. */
const toMs = (seconds: number) => Number((seconds * 1000).toFixed(2))
// Read again as the document changes: the Easing variables listed.
const control = useSceneComputed(() => {
  const span = presetSpan(preset)
  return motionControl(store.graph, {
    duration: span.end - span.start,
    easing: presetEasing(preset)
  })
})

/** The delay while its field is scrubbed; only the commit changes the document. */
const liveDelay = ref<number | null>(null)
const delayMs = computed(() => liveDelay.value ?? toMs(preset.offset))

function edit(change: (current: MotionPreset) => MotionPreset) {
  const node = store.graph.getNode(nodeId)
  if (!node) return
  store.updateNodeWithUndo(
    nodeId,
    { motionPresets: node.motionPresets.map((each, at) => (at === index ? change(each) : each)) },
    presetLabel(preset)
  )
}

function setDelay(ms: number) {
  liveDelay.value = null
  edit((current) => ({ ...current, offset: Math.max(0, ms) / 1000 }))
}

function setTiming(patch: { duration?: number; easing?: Easing }) {
  edit((current) => ({
    ...current,
    settings: {
      ...current.settings,
      ...(patch.duration !== undefined && { duration: patch.duration }),
      ...(patch.easing && { easing: patch.easing })
    }
  }))
}
</script>

<template>
  <PanelSection :label="presetLabel(preset)">
    <div :class="styles.fieldRows()">
      <PanelFieldGroup :label="messages.delay">
        <NumberField
          :model-value="delayMs"
          :min="0"
          :step="10"
          suffix="ms"
          :aria-label="messages.delay"
          data-test-id="motion-preset-delay"
          @update:model-value="liveDelay = $event"
          @commit="setDelay"
          @cancel="liveDelay = null"
        >
          <template #icon><icon-lucide-timer class="size-3.5" /></template>
        </NumberField>
      </PanelFieldGroup>
      <PanelFieldGroup :label="slides.durationAndEasing">
        <div :class="styles.fieldRows()">
          <MotionFields
            :motion="control"
            :bindable="false"
            :duration-label="messages.duration"
            :easing-label="messages.easing"
            name="motion-preset"
            @set="setTiming"
          />
        </div>
      </PanelFieldGroup>
    </div>
  </PanelSection>
</template>
