<script setup lang="ts">
import { computed } from 'vue'

import { useSceneComputed } from '@open-pencil/vue/internal/scene-computed'

import { useEditorStore } from '@/app/editor/active-store'
import { timelineUI } from '@/app/editor/motion/timeline'
import { useHeldContent } from '@/components/ui/overlay/held'
import PanelDrillIn from '@/components/ui/panel/PanelDrillIn.vue'

import { useMotionLabels } from '../labels'
import MotionPanelAnimations from './MotionPanelAnimations.vue'
import MotionPanelEasing from './MotionPanelEasing.vue'
import MotionPanelFields from './MotionPanelFields.vue'
import MotionPanelPreset from './MotionPanelPreset.vue'

/**
 * The Motion tab: the selected layer's animations and keyed fields, and, for what the timeline
 * picked, a page over them: a segment's easing, or a preset's timing.
 */
const store = useEditorStore()
const ui = timelineUI(store)
const { messages, fieldLabel, presetLabel } = useMotionLabels()

const node = useSceneComputed(() => {
  const [id] = store.state.selectedIds
  return id ? (store.graph.getNode(id) ?? null) : null
})

/** What the timeline picked that has a page of its own, as it stands in the document now. */
const detail = useSceneComputed(() => {
  const pick = ui.pick.value
  const target = pick ? store.graph.getNode(pick.nodeId) : undefined
  if (!pick || !target) return null
  if (pick.kind === 'segment') {
    const keyframe = target.keyframeTracks[pick.address]?.keyframes[pick.index]
    return keyframe ? { kind: 'segment' as const, pick, keyframe } : null
  }
  if (pick.kind === 'preset') {
    const preset = target.motionPresets[pick.index]
    return preset ? { kind: 'preset' as const, pick, preset } : null
  }
  return null
})

/** The page keeps what it showed while it slides away after the pick is cleared. */
const open = computed(() => detail.value !== null)
const shown = useHeldContent(detail, open)

const parent = computed(() => {
  if (shown.value?.kind === 'segment')
    return messages.value.fieldEasing({ field: fieldLabel(shown.value.pick.address) })
  if (shown.value?.kind === 'preset') return presetLabel(shown.value.preset)
  return ''
})
</script>

<template>
  <PanelDrillIn
    :open="open"
    :back="messages.back"
    :parent="parent"
    data-test-id="motion-panel"
    @back="ui.pick.value = null"
  >
    <MotionPanelAnimations :node="node" />
    <MotionPanelFields v-if="node" :node="node" />
    <template #detail>
      <MotionPanelEasing
        v-if="shown?.kind === 'segment'"
        :node-id="shown.pick.nodeId"
        :address="shown.pick.address"
        :index="shown.pick.index"
        :keyframe="shown.keyframe"
        @close="ui.pick.value = null"
      />
      <MotionPanelPreset v-else-if="shown?.kind === 'preset'" :preset="shown.preset" />
    </template>
  </PanelDrillIn>
</template>
