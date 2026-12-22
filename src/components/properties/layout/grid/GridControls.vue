<script setup lang="ts">
import { panelNumber } from '@open-pencil/core/geometry'
import type { GridTrackSizing } from '@open-pencil/scene-graph'
import { useMessages } from '@open-pencil/vue/i18n'
import { useLayoutControlsContext } from '@open-pencil/vue/primitives/LayoutControls'

import NumberField from '@/components/inputs/NumberField.vue'
import type { GridTrackProp } from '@/components/properties/layout/types'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

const ctx = useLayoutControlsContext()

const panels = useMessages('panels')
const trackProps: GridTrackProp[] = ['gridTemplateColumns', 'gridTemplateRows']

function defaultTrackValue(sizing: GridTrackSizing): number {
  if (sizing === 'FR') return 1
  if (sizing === 'FIXED') return 100
  return 0
}
</script>

<template>
  <template v-for="trackProp in trackProps" :key="trackProp">
    <div class="mt-2">
      <div class="mb-1 flex items-center justify-between">
        <label class="text-2xs text-muted">
          {{ trackProp === 'gridTemplateColumns' ? panels.columns : panels.rows }}
        </label>
        <IconButton
          :label="trackProp === 'gridTemplateColumns' ? panels.addGridColumn : panels.addGridRow"
          @click="ctx.addTrack(trackProp)"
        >
          <icon-lucide-plus class="size-3.5" />
        </IconButton>
      </div>
      <div class="flex flex-col gap-1">
        <div v-for="(track, i) in ctx.node[trackProp]" :key="i" class="flex items-center gap-1">
          <NumberField
            v-if="track.sizing !== 'AUTO'"
            class="flex-1"
            :icon="`${trackProp === 'gridTemplateColumns' ? 'C' : 'R'}${i + 1}`"
            :model-value="track.value"
            :min="track.sizing === 'FR' ? 1 : 0"
            :suffix="track.sizing === 'FR' ? 'fr' : 'px'"
            @update:model-value="ctx.updateGridTrack(trackProp, i, { value: $event })"
          />
          <span v-else class="flex-1 px-1 text-xs text-muted">{{ ctx.trackLabel(track) }}</span>
          <AppSelect
            :model-value="track.sizing"
            :options="ctx.trackSizingOptions"
            :ui="{ trigger: 'w-24 shrink-0' }"
            @update:model-value="
              ctx.updateGridTrack(trackProp, i, {
                sizing: $event as GridTrackSizing,
                value: defaultTrackValue($event as GridTrackSizing)
              })
            "
          />
          <IconButton
            v-if="ctx.node[trackProp].length > 1"
            :label="
              trackProp === 'gridTemplateColumns' ? panels.removeGridColumn : panels.removeGridRow
            "
            @click="ctx.removeTrack(trackProp, i)"
          >
            <icon-lucide-minus class="size-3.5" />
          </IconButton>
        </div>
      </div>
    </div>
  </template>

  <div class="mt-2 grid grid-cols-2 gap-1.5">
    <NumberField
      :model-value="panelNumber(ctx.node.gridColumnGap)"
      :min="0"
      @update:model-value="ctx.updateProp('gridColumnGap', $event)"
      @commit="(v: number, p: number) => ctx.commitProp('gridColumnGap', v, p)"
      @cancel="ctx.cancelPreview"
    >
      <template #icon>
        <icon-tabler-spacing-horizontal class="size-3" />
      </template>
    </NumberField>
    <NumberField
      :model-value="panelNumber(ctx.node.gridRowGap)"
      :min="0"
      @update:model-value="ctx.updateProp('gridRowGap', $event)"
      @commit="(v: number, p: number) => ctx.commitProp('gridRowGap', v, p)"
      @cancel="ctx.cancelPreview"
    >
      <template #icon>
        <icon-tabler-spacing-vertical class="size-3" />
      </template>
    </NumberField>
  </div>
</template>
