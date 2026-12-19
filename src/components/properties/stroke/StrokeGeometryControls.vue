<script setup lang="ts">
import { MIXED } from '@open-pencil/vue/controls/node-props'
import { isStrokeCapValue, useStrokeControls } from '@open-pencil/vue/controls/stroke'
import { useMessages } from '@open-pencil/vue/i18n'

import NumberField from '@/components/inputs/NumberField.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'

const controls = useStrokeControls()
const { cap, join, miterLimit } = controls
const panels = useMessages('panels')
function setCap(value: string) {
  if (isStrokeCapValue(value)) controls.setCap(value)
}
function setJoin(value: string) {
  if (value === 'MITER' || value === 'BEVEL' || value === 'ROUND') controls.setJoin(value)
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <PanelFieldGroup :label="panels.strokeCap">
      <SegmentedControl
        :model-value="cap === MIXED ? 'MIXED' : cap"
        :options="controls.capOptions"
        :label="panels.strokeCap"
        data-property="stroke-cap"
        @update:model-value="setCap"
      >
        <template #option="{ option }">
          <Tip :label="option.label">
            <icon-lucide-stroke-line-cap-butt v-if="option.value === 'NONE'" class="size-3.5" />
            <icon-lucide-stroke-line-cap-round
              v-else-if="option.value === 'ROUND'"
              class="size-3.5"
            />
            <icon-lucide-stroke-line-cap-square
              v-else-if="option.value === 'SQUARE'"
              class="size-3.5"
            />
            <icon-lucide-arrow-right
              v-else-if="option.value === 'ARROW_LINES'"
              data-direction="physical"
              class="size-3"
            />
            <icon-lucide-triangle v-else class="size-2.5" />
          </Tip>
        </template>
      </SegmentedControl>
    </PanelFieldGroup>
    <PanelFieldGroup :label="panels.strokeJoin">
      <SegmentedControl
        :model-value="join === MIXED ? 'MIXED' : join"
        :options="controls.joinOptions"
        :label="panels.strokeJoin"
        data-property="stroke-join"
        @update:model-value="setJoin"
      >
        <template #option="{ option }">
          <Tip :label="option.label">
            <icon-lucide-stroke-line-join-miter v-if="option.value === 'MITER'" class="size-3.5" />
            <icon-lucide-stroke-line-join-bevel
              v-else-if="option.value === 'BEVEL'"
              class="size-3.5"
            />
            <icon-lucide-stroke-line-join-round v-else class="size-3.5" />
          </Tip>
        </template>
      </SegmentedControl>
    </PanelFieldGroup>
    <PanelFieldGroup :label="panels.strokeMiterLimit">
      <NumberField
        :model-value="miterLimit"
        :min="1"
        data-property="stroke-miter-limit"
        :aria-label="panels.strokeMiterLimit"
        @update:model-value="controls.updateMiterLimit"
        @commit="controls.commitMiterLimit"
      >
        <template #icon><icon-lucide-triangle-right class="size-3" /></template>
      </NumberField>
    </PanelFieldGroup>
  </div>
</template>
