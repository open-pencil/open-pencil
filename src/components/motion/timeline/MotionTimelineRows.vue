<script setup lang="ts">
import { TreeItem, TreeRoot, TreeVirtualizer } from 'reka-ui'
import { computed } from 'vue'

import { remToPx } from '@/app/shell/root-font-size'

import { useMotionTimeline } from './context'
import { keepNavigationKeys } from './keys'
import MotionTimelinePlayhead from './MotionTimelinePlayhead.vue'
import MotionTimelineRow from './MotionTimelineRow.vue'
import { timelineItems, toTimelineItem, type MotionTimelineItem } from './tree'
import { motionTimelineStyles } from './ui'

/**
 * The rows of the timeline as a tree: arrows move between them, and Left and Right fold and
 * unfold a layer. Each row is its header beside its lane, so the two scroll together. Only the
 * rows in view are mounted: each reads the playhead, and a frame can have hundreds.
 */
const { store, outline, ui, labels, pick } = useMotionTimeline()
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

/** A row's height in rem, the `h-7` its header and lane have. */
const ROW_REM = 1.75
const rowHeight = computed(() => remToPx(ROW_REM))

/** The name a row shows, which typing finds it by. */
function rowText(value: unknown): string {
  const item = toTimelineItem(value)
  if (item.kind === 'layer') return item.layer.node.name
  if (item.kind === 'preset') return labels.presetLabel(item.preset.preset)
  return labels.fieldLabel(item.track.address)
}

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
      v-model:expanded="expanded"
      :items="items"
      :get-key="(item: MotionTimelineItem) => item.key"
      :get-children="childrenOf"
      :class="styles.tree()"
      :aria-label="labels.messages.value.animatedLayers"
      @keydown="keepNavigationKeys"
    >
      <TreeVirtualizer
        v-slot="{ item: row }"
        :key="rowHeight"
        :estimate-size="rowHeight"
        :text-content="rowText"
      >
        <TreeItem
          v-slot="{ isExpanded, handleToggle }"
          v-bind="row.bind"
          as-child
          @select="(event: CustomEvent) => choose(event, toTimelineItem(row.value))"
          @toggle="keepClickFromToggling"
        >
          <MotionTimelineRow
            :item="toTimelineItem(row.value)"
            :expanded="isExpanded"
            @toggle="handleToggle"
          />
        </TreeItem>
      </TreeVirtualizer>
    </TreeRoot>
    <MotionTimelinePlayhead />
  </div>
</template>
