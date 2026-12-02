<script setup lang="ts">
import { computed } from 'vue'

import type { MotionOutlineLayer } from '@open-pencil/scene-graph/motion'

import { nodeIcon } from '@/components/icons'

import { useMotionTimeline } from './context'
import { motionTimelineStyles } from './ui'

/** A layer that moves: its name, and a bar over the whole of its motion. */
const { layer, expanded } = defineProps<{ layer: MotionOutlineLayer; expanded: boolean }>()
const emit = defineEmits<{ toggle: [] }>()

const { store, scale, labels } = useMotionTimeline()
const styles = motionTimelineStyles()
const current = computed(() => store.state.selectedIds.has(layer.node.id))
</script>

<template>
  <div :class="styles.row()" :data-current="current || undefined">
    <div :class="styles.head({ class: styles.layerHead() })">
      <button
        type="button"
        tabindex="-1"
        :class="styles.disclosure()"
        :aria-label="
          expanded ? labels.messages.value.collapseLayer : labels.messages.value.expandLayer
        "
        @click.stop="emit('toggle')"
      >
        <icon-lucide-chevron-right data-direction="reading" :class="styles.disclosureIcon()" />
      </button>
      <component :is="nodeIcon(layer.node)" :class="styles.layerIcon()" />
      <span :class="styles.name()">{{ layer.node.name }}</span>
    </div>
    <div :class="styles.lane()" dir="ltr">
      <span
        :class="styles.layerBar()"
        :style="{
          left: `${scale.x(layer.start)}px`,
          width: `${Math.max(4, scale.x(layer.end) - scale.x(layer.start))}px`
        }"
      />
    </div>
  </div>
</template>
