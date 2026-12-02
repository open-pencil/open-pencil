<script setup lang="ts">
import { computed } from 'vue'

import type { SceneNode } from '@open-pencil/scene-graph'
import type { KeyableField } from '@open-pencil/scene-graph/motion'
import { useSceneComputed } from '@open-pencil/vue/internal/scene-computed'

import { useEditorStore } from '@/app/editor/active-store'
import IconButton from '@/components/ui/button/IconButton.vue'

import { useMotionLabels } from '../labels'
import { motionTimelineStyles } from '../ui'
import { keyStateAt, type KeyState } from './keyed-field'

/**
 * A row's keyframe button, as Figma's ◇ beside a field: filled on a keyframe at the playhead,
 * tinted while the fields are keyed elsewhere. It takes the row's keyframes at the playhead away,
 * or keys every field of the row where it stands.
 */
const { node, fields, label } = defineProps<{
  node: SceneNode
  fields: readonly KeyableField[]
  label: string
}>()

const store = useEditorStore()
const { messages } = useMotionLabels()
const styles = motionTimelineStyles()

const states = useSceneComputed<KeyState[]>(() =>
  fields.map((field) => keyStateAt(node, field, store.state.motionPlayhead?.time ?? 0))
)
const state = computed<KeyState>(() => {
  if (states.value.includes('on')) return 'on'
  return states.value.includes('keyed') ? 'keyed' : 'off'
})

function toggle() {
  const on = state.value === 'on'
  const text = on
    ? messages.value.unkeyField({ field: label })
    : messages.value.keyField({ field: label })
  store.undo.runBatch(text, () => {
    for (const [index, field] of fields.entries())
      if (!on || states.value[index] === 'on') store.toggleLayerKeyframe(node.id, field)
  })
}
</script>

<template>
  <IconButton
    :label="
      state === 'on' ? messages.unkeyField({ field: label }) : messages.keyField({ field: label })
    "
    :data-key="state"
    :class="styles.keyButton()"
    @click="toggle"
  >
    <icon-lucide-diamond :class="styles.keyIcon()" />
  </IconButton>
</template>
