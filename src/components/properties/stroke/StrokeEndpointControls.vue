<script setup lang="ts">
import type { StrokeCap } from '@open-pencil/scene-graph'
import type { StrokeEndpoints } from '@open-pencil/vue/controls/stroke'
import { useMessages } from '@open-pencil/vue/i18n'

import StrokeCapSelect from '@/components/stroke-cap/StrokeCapSelect.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import LeftToRight from '@/components/ui/direction/LeftToRight.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'

/** The caps at a stroke's ends, as Figma's Stroke panel shows them. */
const { endpoints } = defineProps<{ endpoints: StrokeEndpoints }>()
const emit = defineEmits<{
  set: [side: 'start' | 'end', cap: StrokeCap]
  setAll: [cap: StrokeCap]
  swap: []
}>()
const panels = useMessages('panels')
const strokeText = useMessages('panels/stroke')
</script>

<template>
  <LeftToRight v-if="endpoints.kind === 'pair'">
    <div class="mt-1.5 flex items-end gap-1.5">
      <PanelFieldGroup :label="panels.connectorStart" class="w-22 flex-none">
        <StrokeCapSelect
          plain
          icon-only
          side="start"
          :cap="endpoints.start"
          :label="panels.connectorStart"
          data-property="stroke-start-cap"
          @select="emit('set', 'start', $event)"
        />
      </PanelFieldGroup>
      <PanelFieldGroup :label="panels.connectorEnd" class="min-w-0 flex-1">
        <StrokeCapSelect
          plain
          icon-only
          side="end"
          :cap="endpoints.end"
          :label="panels.connectorEnd"
          data-property="stroke-end-cap"
          @select="emit('set', 'end', $event)"
        />
      </PanelFieldGroup>
      <IconButton
        :label="strokeText.swapStrokeEndpoints"
        :disabled="!endpoints.canSwap"
        class="h-6 w-7.5 shrink-0"
        data-property="stroke-swap-endpoints"
        @click="emit('swap')"
      >
        <icon-lucide-arrow-left-right data-direction="physical" class="size-3.5" />
      </IconButton>
    </div>
  </LeftToRight>
  <PanelFieldGroup v-else :label="strokeText.strokeEndpoints" class="me-9 mt-1.5">
    <StrokeCapSelect
      plain
      side="end"
      :cap="endpoints.cap"
      :label="strokeText.strokeEndpoints"
      data-property="stroke-endpoints"
      @select="emit('setAll', $event)"
    />
  </PanelFieldGroup>
</template>
