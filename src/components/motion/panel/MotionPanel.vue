<script setup lang="ts">
import { useSceneComputed } from '@open-pencil/vue/internal/scene-computed'

import { useEditorStore } from '@/app/editor/active-store'
import { timelineUI } from '@/app/editor/motion/timeline'

import MotionPanelAnimations from './MotionPanelAnimations.vue'
import MotionPanelEasing from './MotionPanelEasing.vue'
import MotionPanelFields from './MotionPanelFields.vue'
import MotionPanelPreset from './MotionPanelPreset.vue'
import { motionPanelStyles } from './ui'

/**
 * The Motion tab: what the timeline picked, the easing of the stretch into a keyframe or a
 * preset's timing, each a section as the deck's Animate tab shows a step's; then the selected
 * layer's animations and its fields at the playhead.
 */
const store = useEditorStore()
const ui = timelineUI(store)
const styles = motionPanelStyles()

const node = useSceneComputed(() => {
  const [id] = store.state.selectedIds
  return id ? (store.graph.getNode(id) ?? null) : null
})

/** What the timeline picked that has settings of its own, as it stands in the document now. */
const picked = useSceneComputed(() => {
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
</script>

<template>
  <div data-test-id="motion-panel" :class="styles.root()">
    <MotionPanelEasing
      v-if="picked?.kind === 'segment'"
      :node-id="picked.pick.nodeId"
      :address="picked.pick.address"
      :index="picked.pick.index"
      :keyframe="picked.keyframe"
    />
    <MotionPanelPreset
      v-else-if="picked?.kind === 'preset'"
      :node-id="picked.pick.nodeId"
      :index="picked.pick.index"
      :preset="picked.preset"
    />
    <MotionPanelAnimations :node="node" />
    <MotionPanelFields v-if="node" :node="node" />
  </div>
</template>
