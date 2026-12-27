<script setup lang="ts">
import { computed } from 'vue'

import type { Easing } from '@open-pencil/scene-graph'
import type { Keyframe } from '@open-pencil/scene-graph/motion'
import {
  bindMotion,
  motionControl,
  setMotion,
  type MotionPatch
} from '@open-pencil/vue/controls/motion'
import { useSceneComputed } from '@open-pencil/vue/internal/scene-computed'

import { useEditorStore } from '@/app/editor/active-store'
import MotionFields from '@/components/inputs/MotionFields.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import { useMotionLabels } from '../labels'

/**
 * The easing that shapes the stretch arriving at a keyframe, in the field every easing in the
 * editor uses, which can follow an Easing variable as a keyframe can.
 */
const { nodeId, address, index, keyframe } = defineProps<{
  nodeId: string
  address: string
  index: number
  keyframe: Keyframe
}>()

const store = useEditorStore()
const { messages, fieldLabel } = useMotionLabels()

const label = computed(() => messages.value.fieldEasing({ field: fieldLabel(address) }))
/** The keyframe's easing as a motion without a duration of its own. */
const motion = computed(() => ({
  duration: 0,
  easing: keyframe.easing,
  ...(keyframe.easingVariableId && { easingVariableId: keyframe.easingVariableId })
}))
// Read again as the document changes: an Easing variable's value and the variables listed.
const control = useSceneComputed(() => motionControl(store.graph, motion.value))

function write(next: { easing: Easing; easingVariableId?: string }) {
  const node = store.graph.getNode(nodeId)
  const track = node?.keyframeTracks[address]
  if (!node || !track) return
  const keyframes = track.keyframes.map((each, at) => {
    if (at !== index) return each
    const { easingVariableId: _old, ...rest } = each
    return next.easingVariableId
      ? { ...rest, easing: next.easing, easingVariableId: next.easingVariableId }
      : { ...rest, easing: next.easing }
  })
  store.updateNodeWithUndo(
    nodeId,
    { keyframeTracks: { ...node.keyframeTracks, [address]: { ...track, keyframes } } },
    label.value
  )
}

function bind(variableId: string | null) {
  write(bindMotion(store.graph, motion.value, 'easing', variableId))
}
</script>

<template>
  <PanelSection :label="label">
    <MotionFields
      :motion="control"
      :duration="false"
      :easing-label="messages.easing"
      name="motion-keyframe"
      @set="(patch: MotionPatch) => write(setMotion(motion, patch))"
      @bind="(_field: 'duration' | 'easing', variableId: string | null) => bind(variableId)"
    />
  </PanelSection>
</template>
