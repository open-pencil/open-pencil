<script setup lang="ts">
import { computed, ref, type ComponentPublicInstance } from 'vue'

import { TITLE_ACTIONS, type TitleAction } from '@open-pencil/core/canvas'
import { useMessages } from '@open-pencil/vue/i18n'
import { useFlatReorderDrag } from '@open-pencil/vue/shared/drag'

import {
  ACTION_VISIBILITIES,
  actionVisibility,
  LAST_FRAME_ACTION,
  setActionVisibility,
  type ActionVisibility,
  placeFrameHeaderEntry,
  setFrameHeaderEntryHidden,
  type FrameHeaderEntry,
  type FrameHeaderLayout
} from '@/app/editor/frame-header/layout'
import { frameHeaderIcons, useFrameHeaderLabels } from '@/components/canvas/frame-header/labels'
import ToolbarLayoutJoint from '@/components/settings/toolbar/ToolbarLayoutJoint.vue'
import ToolbarLayoutRow, {
  type ToolbarRowControl
} from '@/components/settings/toolbar/ToolbarLayoutRow.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/**
 * One end of the frame header, its marks or its actions, each with a switch and a place in the
 * order: dragged, or moved with its grip's arrow keys and its options. More keeps the last place.
 */
const { list, label } = defineProps<{ list: 'marks' | 'actions'; label: string }>()
const layout = defineModel<FrameHeaderLayout>({ required: true })

const labels = useFrameHeaderLabels()
const settings = useMessages('settings')
const entries = computed<readonly FrameHeaderEntry[]>(() => layout.value[list])
const movable = computed(() => entries.value.filter((entry) => entry !== LAST_FRAME_ACTION))
const entryOf = (id: string | null) => entries.value.find((entry) => entry === id)

const drag = useFlatReorderDrag({
  items: () => entries.value.map((id) => ({ id })),
  operations: (source, target) => {
    // Each list keeps its own entries: marks are drawn at one end and actions at the other.
    const takes = entryOf(source) !== undefined && source !== LAST_FRAME_ACTION
    return { 'reorder-before': takes, 'reorder-after': takes && target !== LAST_FRAME_ACTION }
  },
  onMove: (source, index) => {
    const entry = entryOf(source)
    if (entry) layout.value = placeFrameHeaderEntry(layout.value, entry, index)
  }
})

/** The joint a dragged row would land on: above the target row, or below it. */
const dropJoint = computed(() => {
  const operation = drag.instruction.value?.operation
  const target = entries.value.map(String).indexOf(drag.instructionTargetId.value ?? '')
  if (target === -1 || !operation) return null
  return operation === 'reorder-before' ? target : target + 1
})

function setupRow(element: Element | ComponentPublicInstance | null, entry: FrameHeaderEntry) {
  drag.setupItem(element instanceof HTMLElement ? element : null, () => ({ id: entry }))
}

const visibilityOptions = computed(() =>
  ACTION_VISIBILITIES.map((value) => ({
    value,
    label: {
      always: settings.value.frameHeaderAlways,
      hover: settings.value.frameHeaderOnHover,
      off: settings.value.frameHeaderOff
    }[value]
  }))
)

const isAction = (entry: FrameHeaderEntry): entry is TitleAction =>
  TITLE_ACTIONS.some((action) => action === entry)

function setVisibility(action: TitleAction, value: ActionVisibility) {
  layout.value = setActionVisibility(layout.value, action, value)
}

/** The control used to move a row, which keeps focus where the row lands. */
const focusRequest = ref<{ entry: FrameHeaderEntry; control: ToolbarRowControl } | null>(null)

function move(entry: FrameHeaderEntry, step: -1 | 1, control: ToolbarRowControl) {
  layout.value = placeFrameHeaderEntry(layout.value, entry, entries.value.indexOf(entry) + step)
  focusRequest.value = { entry, control }
}
</script>

<template>
  <div class="flex flex-col gap-1.5" role="group" :aria-label="label" :data-list="list">
    <span class="text-2xs text-muted">{{ label }}</span>
    <div class="flex flex-col rounded border border-border">
      <template v-for="(entry, index) in entries" :key="entry">
        <ToolbarLayoutJoint
          :kind="index === 0 ? 'end' : 'inside'"
          :dropping="dropJoint === index"
        />
        <div
          :ref="(element) => setupRow(element, entry)"
          class="data-[dragging]:opacity-40"
          :data-entry="entry"
          :data-dragging="drag.draggingId.value === entry || undefined"
        >
          <ToolbarLayoutRow
            :label="labels[entry]"
            :description="entry === 'play' ? settings.frameHeaderPlayHint : undefined"
            :icon="frameHeaderIcons[entry]"
            shortcut=""
            :hidden="layout.hidden.includes(entry)"
            :pinned="false"
            :can-move-up="entry !== LAST_FRAME_ACTION && index > 0"
            :can-move-down="entry !== LAST_FRAME_ACTION && index < movable.length - 1"
            :in-flyout="false"
            :drop-target="false"
            :focus="focusRequest?.entry === entry ? focusRequest.control : null"
            @move="(step, control) => move(entry, step, control)"
            @focused="focusRequest = null"
            @update:shown="(shown) => (layout = setFrameHeaderEntryHidden(layout, entry, !shown))"
          >
            <template v-if="isAction(entry)" #control>
              <AppSelect
                :model-value="actionVisibility(layout, entry)"
                :options="visibilityOptions"
                :label="settings.frameHeaderShowWhen({ tool: labels[entry] })"
                size="xs"
                :ui="{ trigger: 'w-32' }"
                @update:model-value="(value) => setVisibility(entry, value)"
              />
            </template>
          </ToolbarLayoutRow>
        </div>
      </template>
      <ToolbarLayoutJoint kind="end" :dropping="dropJoint === entries.length" />
    </div>
  </div>
</template>
