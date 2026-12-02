<script setup lang="ts">
import type { SceneNode } from '@open-pencil/scene-graph'

import { useEditorStore } from '@/app/editor/active-store'
import { timelineUI } from '@/app/editor/motion/timeline'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import PanelItemRow from '@/components/ui/panel/PanelItemRow.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import { useMotionLabels } from '../labels'
import { motionTimelineStyles } from '../ui'

/** The presets a layer applies, each opening its page from the row. */
const { node } = defineProps<{ node: SceneNode | null }>()

const store = useEditorStore()
const ui = timelineUI(store)
const { messages, presetLabel } = useMotionLabels()
const styles = motionTimelineStyles()

function remove(index: number) {
  if (!node) return
  store.updateNodeWithUndo(
    node.id,
    { motionPresets: node.motionPresets.toSpliced(index, 1) },
    messages.value.removeAnimation
  )
}
</script>

<template>
  <PanelSection :label="messages.animations" :empty="!node || node.motionPresets.length === 0">
    <PanelItemRow v-for="(preset, index) in node?.motionPresets ?? []" :key="index">
      <button
        type="button"
        :class="styles.animation()"
        @click="node && (ui.pick.value = { kind: 'preset', nodeId: node.id, index })"
      >
        <icon-lucide-wand-sparkles :class="styles.animationIcon()" />
        <span :class="styles.animationName()">{{ presetLabel(preset) }}</span>
      </button>
      <template #rail="{ removeClass }">
        <IconButton :label="messages.removeAnimation" :class="removeClass" @click="remove(index)">
          <icon-lucide-minus class="size-3" />
        </IconButton>
      </template>
    </PanelItemRow>
    <template #emptyAction>
      <AppPlaceholder
        size="compact"
        :fill="false"
        :label="node ? messages.noAnimations : messages.pickLayer"
      />
    </template>
  </PanelSection>
</template>
