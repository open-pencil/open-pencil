<script setup lang="ts">
import { TreeItem, TreeRoot } from 'reka-ui'
import { computed } from 'vue'

import { useMotionTimeline } from './context'
import { keepNavigationKeys } from './keys'
import MotionTimelineLayerRow from './MotionTimelineLayerRow.vue'
import MotionTimelinePresetRow from './MotionTimelinePresetRow.vue'
import MotionTimelineTrackRow from './MotionTimelineTrackRow.vue'
import { timelineItems, type MotionTimelineItem } from './tree'
import { motionTimelineStyles } from './ui'

/**
 * The rows of the timeline as a tree: arrows move between them, and Left and Right fold and
 * unfold a layer. Each row is its header beside its lane, so the two scroll together.
 */
const { store, outline, ui, scale, playhead, labels, pick } = useMotionTimeline()
const styles = motionTimelineStyles()

const items = computed(() => timelineItems(outline.value))

/** The layers open in the tree: every one but those folded. */
const expanded = computed({
  get: () => items.value.map((item) => item.key).filter((key) => !ui.collapsed.value.has(key)),
  set: (keys: string[]) => {
    ui.collapsed.value = new Set(
      items.value.map((item) => item.key).filter((key) => !keys.includes(key))
    )
  }
})

const childrenOf = (item: MotionTimelineItem) => (item.kind === 'layer' ? item.children : undefined)

/**
 * A row taken by a click, Enter, or Space selects what it shows: its layer, or a preset's row its
 * preset, which the Motion tab then shows. The tree keeps no selection of its own.
 */
function choose(event: CustomEvent, item: MotionTimelineItem) {
  event.preventDefault()
  if (item.kind === 'preset')
    pick({ kind: 'preset', nodeId: item.layer.node.id, index: item.preset.index })
  else if (!store.state.selectedIds.has(item.layer.node.id)) store.select([item.layer.node.id])
}

/** A click toggles nothing: the chevron folds a layer, and the rest of a row picks what it shows. */
function keepClickFromToggling(event: CustomEvent<{ originalEvent?: Event }>) {
  if (event.detail.originalEvent?.type === 'click') event.preventDefault()
}
</script>

<template>
  <div :class="styles.body()">
    <TreeRoot
      v-slot="{ flattenItems }"
      v-model:expanded="expanded"
      :items="items"
      :get-key="(item: MotionTimelineItem) => item.key"
      :get-children="childrenOf"
      :class="styles.tree()"
      :aria-label="labels.messages.value.animatedLayers"
      @keydown="keepNavigationKeys"
    >
      <TreeItem
        v-for="row in flattenItems"
        :key="row._id"
        v-slot="{ isExpanded, handleToggle }"
        v-bind="row.bind"
        as-child
        @select="(event: CustomEvent) => choose(event, row.value)"
        @toggle="keepClickFromToggling"
      >
        <MotionTimelineLayerRow
          v-if="row.value.kind === 'layer'"
          :layer="row.value.layer"
          :expanded="isExpanded"
          @toggle="handleToggle"
        />
        <MotionTimelinePresetRow
          v-else-if="row.value.kind === 'preset'"
          :layer="row.value.layer"
          :preset="row.value.preset"
        />
        <MotionTimelineTrackRow v-else :layer="row.value.layer" :track="row.value.track" />
      </TreeItem>
      <div :class="styles.lanesOverlay()" dir="ltr" aria-hidden="true">
        <span
          :class="styles.playheadLine()"
          :style="{ left: `${scale.x(playhead.time.value)}px` }"
        />
      </div>
    </TreeRoot>
  </div>
</template>
