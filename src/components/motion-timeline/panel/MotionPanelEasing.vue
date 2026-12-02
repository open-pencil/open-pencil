<script setup lang="ts">
import type { Easing } from '@open-pencil/scene-graph'
import type { Keyframe } from '@open-pencil/scene-graph/motion'

import { useEditorStore } from '@/app/editor/active-store'
import EasingEditor from '@/components/variables/easing/EasingEditor.vue'

import { useMotionLabels } from '../labels'
import { motionTimelineStyles } from '../ui'

/** The easing that shapes the stretch arriving at a keyframe, as the easing editor edits it. */
const { nodeId, address, index, keyframe } = defineProps<{
  nodeId: string
  address: string
  index: number
  keyframe: Keyframe
}>()
const emit = defineEmits<{ close: [] }>()

const store = useEditorStore()
const { messages, fieldLabel } = useMotionLabels()
const styles = motionTimelineStyles()

function update(easing: Easing) {
  const node = store.graph.getNode(nodeId)
  const track = node?.keyframeTracks[address]
  if (!node || !track) return
  const keyframes = track.keyframes.map((each, at) => (at === index ? { ...each, easing } : each))
  store.updateNodeWithUndo(
    nodeId,
    { keyframeTracks: { ...node.keyframeTracks, [address]: { ...track, keyframes } } },
    messages.value.fieldEasing({ field: fieldLabel(address) })
  )
}
</script>

<template>
  <div data-slot="easing" :class="styles.easing()">
    <EasingEditor :easing="keyframe.easing" @update="update" @close="emit('close')" />
  </div>
</template>
